"""The independent readers of a report file (decision 0031, D2).

The report engine makes a package's files in TypeScript. Three it made from its fixture content
(fictional names) are committed under ``samples/``: the client workbook, one vehicle's Word
document and the summary deck, with ``expected.json`` beside them, which the same engine wrote
from the same content. Here a second implementation opens each file (openpyxl, python-docx and
python-pptx, development-only dependencies) and what it reads must be what the content says.
Python checks a file; it never makes one. ``python-samples.test.ts`` in the engine fails when the
samples are not what it makes today, and rewrites them with the command below.
"""

from __future__ import annotations

import json
import warnings
import zipfile
from collections import Counter
from collections.abc import Callable
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from typing import TypedDict, cast

from docx import Document
from docx.table import Table
from openpyxl import load_workbook
from openpyxl.utils.cell import coordinate_to_tuple
from pptx import Presentation
from pptx.shapes.autoshape import Shape

SAMPLES = Path(__file__).parent / "samples"
REWRITE = (
    "PB_WRITE_PYTHON_SAMPLES=1 pnpm exec vitest run "
    "packages/report-engine/src/python-samples.test.ts"
)
CENT = Decimal("0.01")


class Place(TypedDict):
    sheet: str
    cell: str


class Figure(Place):
    decimal: str
    format: str


class Text(Place):
    text: str


class WorkbookSample(TypedDict):
    file: str
    sheets: list[str]
    figures: list[Figure]
    missing: list[Place]
    texts: list[Text]


class Block(TypedDict, total=False):
    paragraph: str
    table: list[list[str]]


class Shown(TypedDict):
    decimal: str
    style: str


class DocumentSample(TypedDict):
    file: str
    blocks: list[Block]
    figures: list[Shown]


class Box(TypedDict):
    name: str
    text: str


class DeckSample(TypedDict):
    file: str
    slides: list[list[Box]]


class Expected(TypedDict):
    placeholder: str
    workbook: WorkbookSample
    document: DocumentSample
    deck: DeckSample


def expected() -> Expected:
    path = SAMPLES / "expected.json"
    assert path.is_file(), f"{path} is missing; the engine writes it with: {REWRITE}"
    return cast(Expected, json.loads(path.read_text(encoding="utf-8")))


def sample(name: str) -> Path:
    """A sample file, every entry of its zip whole (the standard library checks each CRC)."""
    path = SAMPLES / name
    assert path.is_file(), f"{path} is missing; the engine writes it with: {REWRITE}"
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None, f"{name} has an entry whose CRC does not match"
    return path


def opened[Opened](open_file: Callable[[Path], Opened], path: Path) -> Opened:
    """The file as a reader opens it, with every warning an error: a reader that reports a part
    it had to repair or leave out fails the test."""
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        return open_file(path)


def parts_of(path: Path) -> set[str]:
    """The parts of a package: every entry of its zip but the content types and relationships."""
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
    return {n for n in names if n != "[Content_Types].xml" and not n.endswith(".rels")}


def decimal_of(value: object) -> Decimal:
    """A number cell as openpyxl gives it back, an int or a float, as a decimal. A float is read
    by its shortest repr, which for the at most 15 significant digits the writer keeps is exactly
    the decimal written: a figure to the cent reads back to the cent, or the test fails."""
    assert isinstance(value, int | float) and not isinstance(value, bool), f"{value!r}"
    return Decimal(repr(value)) if isinstance(value, float) else Decimal(value)


def shown(figure: Shown) -> str:
    """A figure as a document prints it, to the places the workbook's format of the same style
    shows, half away from zero: money to the cent with a separator at each thousand, a rate as a
    percentage to two places, a count as it is stored."""
    value = Decimal(figure["decimal"])
    if figure["style"] == "money":
        return f"{value.quantize(CENT, rounding=ROUND_HALF_UP):,}"
    if figure["style"] == "percent":
        return f"{(value * 100).quantize(CENT, rounding=ROUND_HALF_UP)}%"
    return figure["decimal"]


def test_openpyxl_reads_back_every_figure_and_text_of_the_workbook() -> None:
    want = expected()
    book = want["workbook"]
    workbook = opened(load_workbook, sample(book["file"]))
    assert workbook.sheetnames == book["sheets"]

    for figure in book["figures"]:
        cell = workbook[figure["sheet"]].cell(*coordinate_to_tuple(figure["cell"]))
        where = f"{figure['sheet']}!{figure['cell']}"
        assert decimal_of(cell.value) == Decimal(figure["decimal"]), where
        assert cell.number_format == figure["format"], where
    for place in book["missing"]:
        value = workbook[place["sheet"]].cell(*coordinate_to_tuple(place["cell"])).value
        assert value == want["placeholder"], f"{place['sheet']}!{place['cell']}: {value!r}"
    for text in book["texts"]:
        value = workbook[text["sheet"]].cell(*coordinate_to_tuple(text["cell"])).value
        assert value == text["text"], f"{text['sheet']}!{text['cell']}"

    # And nothing else: every cell that holds a value is one of those.
    named = {(p["sheet"], p["cell"]) for p in [*book["figures"], *book["missing"], *book["texts"]]}
    held = {
        (sheet.title, cell.coordinate)
        for sheet in workbook.worksheets
        for row in sheet.iter_rows()
        for cell in row
        if cell.value is not None
    }
    assert held == named


def test_python_docx_reads_back_every_block_and_figure_of_the_document() -> None:
    want = expected()["document"]
    path = sample(want["file"])
    document = opened(lambda p: Document(str(p)), path)

    blocks: list[Block] = [
        {"table": [[cell.text for cell in row.cells] for row in item.rows]}
        if isinstance(item, Table)
        else {"paragraph": item.text}
        for item in document.iter_inner_content()
    ]
    assert blocks == want["blocks"]
    cells = Counter(text for block in blocks for row in block.get("table", []) for text in row)
    figures = Counter(shown(figure) for figure in want["figures"])
    assert not figures - cells, f"figures the document does not show: {figures - cells}"

    reached = {str(part.partname).lstrip("/") for part in document.part.package.iter_parts()}
    assert reached == parts_of(path)


def test_python_pptx_reads_back_every_text_of_the_deck() -> None:
    want = expected()["deck"]
    path = sample(want["file"])
    deck = opened(lambda p: Presentation(str(p)), path)

    slides = list(deck.slides)
    assert len(slides) == len(want["slides"])
    for number, (slide, boxes) in enumerate(zip(slides, want["slides"], strict=True), start=1):
        shapes = {shape.name: shape for shape in slide.shapes if isinstance(shape, Shape)}
        for box in boxes:
            shape = shapes.get(box["name"])
            assert shape is not None and shape.has_text_frame, f"slide {number}: {box['name']}"
            assert shape.text_frame.text == box["text"], f"slide {number}: {box['name']}"
        written = {name for name, shape in shapes.items() if shape.has_text_frame}
        said = {name for name in written if shapes[name].text_frame.text != ""}
        assert said <= {box["name"] for box in boxes}, f"slide {number}: text in no box written"

    reached = {str(part.partname).lstrip("/") for part in deck.part.package.iter_parts()}
    assert reached == parts_of(path)
