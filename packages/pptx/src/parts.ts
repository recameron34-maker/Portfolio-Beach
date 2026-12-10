/**
 * The parts every deck holds unchanged (decision 0031, D22): the theme, one slide master, one
 * blank layout and the presentation properties. A slide needs a layout, a layout a master and a
 * master a theme, so the four are the least a deck can hold beside its slides. Nothing here
 * draws: the master is a white ground with no placeholder, and the theme exists to name the font
 * and to fill the colour and format slots the schema requires. Those slots are black, white and
 * grey; a colour a shape uses comes from the caller.
 */
import { NS_RELATIONSHIPS_DOCUMENT, XML_DECLARATION } from '@pb/xlsx/opc';
import { escapeAttribute } from '@pb/xlsx/package';

export const NS_DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const NS_PRESENTATION = 'http://schemas.openxmlformats.org/presentationml/2006/main';
/** The namespaces a presentation, a slide, a layout and a master declare. */
export const NAMESPACES = `xmlns:a="${NS_DRAWING}" xmlns:r="${NS_RELATIONSHIPS_DOCUMENT}" xmlns:p="${NS_PRESENTATION}"`;

/** Master and layout ids share one range, from 2147483648, and none may repeat in a deck. */
export const MASTER_ID = 2_147_483_648;
export const LAYOUT_ID = 2_147_483_649;
/** A shape tree starts with the group that is the slide itself, id 1; the first shape is 2. */
export const FIRST_SHAPE_ID = 2;
export const SHAPE_TREE_HEAD =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/>' +
  '<a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const COLOR_MAP =
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2"' +
  ' accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink"' +
  ' folHlink="folHlink"/>';

export const SLIDE_MASTER_XML =
  `${XML_DECLARATION}<p:sldMaster ${NAMESPACES}><p:cSld>` +
  '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' +
  `<p:spTree>${SHAPE_TREE_HEAD}</p:spTree></p:cSld>${COLOR_MAP}` +
  `<p:sldLayoutIdLst><p:sldLayoutId id="${LAYOUT_ID}" r:id="rId1"/></p:sldLayoutIdLst>` +
  '<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>';

export const SLIDE_LAYOUT_XML =
  `${XML_DECLARATION}<p:sldLayout ${NAMESPACES} type="blank" preserve="1">` +
  `<p:cSld name="Blank"><p:spTree>${SHAPE_TREE_HEAD}</p:spTree></p:cSld>` +
  '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';

export const PRESENTATION_PROPERTIES_XML = `${XML_DECLARATION}<p:presentationPr xmlns:p="${NS_PRESENTATION}"/>`;

/** The twelve slots of a colour scheme, in the schema's order: text is black on a white ground. */
const COLOR_SLOTS: readonly (readonly [slot: string, rgb: string])[] = [
  ['dk1', '000000'],
  ['lt1', 'FFFFFF'],
  ['dk2', '000000'],
  ['lt2', 'FFFFFF'],
  ...['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map(
    (slot) => [slot, '808080'] as const,
  ),
  ['hlink', '000000'],
  ['folHlink', '000000'],
];

const three = (xml: string): string => xml.repeat(3);
const PLACEHOLDER_FILL = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
/** The schema asks for at least three of each; no shape this package writes refers to one. */
const FORMAT_SCHEME =
  '<a:fmtScheme name="Plain">' +
  `<a:fillStyleLst>${three(PLACEHOLDER_FILL)}</a:fillStyleLst>` +
  `<a:lnStyleLst>${three(`<a:ln w="9525">${PLACEHOLDER_FILL}</a:ln>`)}</a:lnStyleLst>` +
  `<a:effectStyleLst>${three('<a:effectStyle><a:effectLst/></a:effectStyle>')}</a:effectStyleLst>` +
  `<a:bgFillStyleLst>${three(PLACEHOLDER_FILL)}</a:bgFillStyleLst></a:fmtScheme>`;

/**
 * The theme part. It names the font for headings and for body text; none is embedded, so a
 * program that lacks the font shows the text in one of its own.
 */
export function themeXml(font: string): string {
  const fonts = `<a:latin typeface="${escapeAttribute(font)}"/><a:ea typeface=""/><a:cs typeface=""/>`;
  const colors = COLOR_SLOTS.map(
    ([slot, rgb]) => `<a:${slot}><a:srgbClr val="${rgb}"/></a:${slot}>`,
  );
  return (
    `${XML_DECLARATION}<a:theme xmlns:a="${NS_DRAWING}" name="Plain"><a:themeElements>` +
    `<a:clrScheme name="Plain">${colors.join('')}</a:clrScheme>` +
    `<a:fontScheme name="Plain"><a:majorFont>${fonts}</a:majorFont><a:minorFont>${fonts}</a:minorFont></a:fontScheme>` +
    `${FORMAT_SCHEME}</a:themeElements></a:theme>`
  );
}
