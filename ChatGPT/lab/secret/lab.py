"""Loopback-only server for the Portfolio Beach Lab pilots."""
import argparse
import hashlib
import json
import os
import secrets
import sqlite3
import time
from contextlib import closing
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit

import dashboard
import finance_views
import portal
import feeds
import quarter
import quarter_views
import team_views
import surveillance
from theme import FONTS
import onboarding
import runs
import views
from pilots import PILOTS, credit_claims, trade_breaks

DEFAULT_DB = Path.home() / ".local/state/portfolio-beach-lab/reviews.sqlite"
COOKIE = "pb_lab_session"
SESSION_AGE = 8 * 3600


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def database(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    return db


def initialize(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(database(path)) as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS invites
              (digest TEXT PRIMARY KEY, reviewer TEXT NOT NULL, role TEXT NOT NULL, expires INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS sessions
              (digest TEXT PRIMARY KEY, reviewer TEXT NOT NULL, role TEXT NOT NULL, expires INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS reviews
              (item TEXT PRIMARY KEY, reviewer TEXT NOT NULL, decision TEXT NOT NULL, note TEXT NOT NULL,
               at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE IF NOT EXISTS pilot_runs
              (pilot TEXT PRIMARY KEY, started_at INTEGER, started_by TEXT, finished_at INTEGER,
               finished_by TEXT, note TEXT, development TEXT, manual_seconds INTEGER,
               copilot_seconds INTEGER, result TEXT);
            CREATE TABLE IF NOT EXISTS onboarding_events
              (id INTEGER PRIMARY KEY, pilot TEXT NOT NULL, state TEXT NOT NULL, actor TEXT NOT NULL,
               use_case TEXT NOT NULL, measure TEXT NOT NULL, note TEXT NOT NULL,
               at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE IF NOT EXISTS access_events
              (id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
               event TEXT NOT NULL, reviewer TEXT, role TEXT);
        """)
        db.executescript(portal.SCHEMA + surveillance.SCHEMA + quarter.SCHEMA + feeds.SCHEMA)


def access_event(db, event, reviewer=None, role=None):
    db.execute("INSERT INTO access_events(event, reviewer, role) VALUES(?,?,?)",
               (event, reviewer, role))


def revoke(db, reviewer):
    with db:
        db.execute("DELETE FROM invites WHERE reviewer=?", (reviewer,))
        db.execute("DELETE FROM sessions WHERE reviewer=?", (reviewer,))
        access_event(db, "Revoked access", reviewer)


def issue(db, reviewer, role):
    token = secrets.token_urlsafe(32)
    with db:
        db.execute("INSERT INTO invites VALUES (?,?,?,?)", (digest(token), reviewer, role, int(time.time()) + 3600))
        access_event(db, "Issued invitation", reviewer, role)
    return token


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Routes and credentials need no console logging.

    def reply(self, status, html="", headers=(), mime="text/html; charset=utf-8"):
        payload = html if isinstance(html, bytes) else html.encode()
        self.send_response(status)
        for name, value in (
            ("Content-Type", mime), ("Cache-Control", "no-store"),
            ("Content-Security-Policy", "default-src 'none'; font-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"),
            ("X-Content-Type-Options", "nosniff"), ("X-Robots-Tag", "noindex, nofollow"),
            ("Referrer-Policy", "same-origin"), ("Content-Length", str(len(payload))), *headers,
        ):
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(payload)

    def redirect(self, path, cookie=None):
        extra = [("Location", views.BASE + path)]
        if cookie is not None:
            token, age = cookie
            extra.append(("Set-Cookie", f"{COOKIE}={token}; Path=/secret; HttpOnly; SameSite=Strict; Max-Age={age}"))
        self.reply(303, headers=extra)

    def session_digest(self):
        cookies = SimpleCookie()
        try:
            cookies.load(self.headers.get("Cookie", ""))
        except CookieError:
            return ""
        return digest(cookies[COOKIE].value) if COOKIE in cookies else ""

    def route(self):
        host = self.headers.get("Host")
        port = self.server.server_port
        if host not in {f"127.0.0.1:{port}", f"localhost:{port}"}:
            return self.reply(403)
        url = urlsplit(self.path)
        path = url.path
        if path != "/secret" and not path.startswith("/secret/"):
            return self.reply(404)
        post = self.command == "POST"
        fields = {}
        if post:
            if self.headers.get("Origin") != "http://" + host:
                return self.reply(403)
            size = self.headers.get("Content-Length", "")
            if not size.isascii() or not size.isdecimal() or len(size) > 5 or int(size) > 8192:
                return self.reply(413)
            if self.headers.get_content_type() != "application/x-www-form-urlencoded":
                return self.reply(415)
            fields = {k: v[0] for k, v in parse_qs(self.rfile.read(int(size)).decode("utf-8", "replace")).items() if len(v) == 1}

        with closing(database(self.server.db_path)) as db:
            now = int(time.time())
            if post and path == "/secret/login":
                token = secrets.token_urlsafe(32)
                with db:
                    invite = db.execute("DELETE FROM invites WHERE digest=? AND expires>? RETURNING reviewer,role",
                                        (digest(fields.get("invite", "")), now)).fetchone()
                    if invite:
                        db.execute("INSERT INTO sessions VALUES (?,?,?,?)", (digest(token), *invite, now + SESSION_AGE))
                        access_event(db, "Signed in", invite["reviewer"], invite["role"])
                    else:
                        access_event(db, "Rejected invitation")
                if invite:
                    if invite["role"].startswith("team-"):
                        return self.redirect("/teams/" + invite["role"].removeprefix("team-"), (token, SESSION_AGE))
                    return self.redirect({"cfo": "/positions", "reporting": "/reports"}.get(invite["role"], "/"), (token, SESSION_AGE))
                return self.reply(401, views.login("The invitation is invalid or expired."))
            identity = self.session_digest()
            user = db.execute("SELECT * FROM sessions WHERE digest=? AND expires>?", (identity, now)).fetchone()
            if not user:
                with db:
                    access_event(db, "Denied anonymous request")
                return self.reply(401, views.login())
            role = user["role"]
            if path == "/secret/teams" or path.startswith("/secret/teams/"):
                return self.team_workflow(db, user, path, fields, post)
            if role.startswith("team-"):
                team = role.removeprefix("team-")
                if not post and path in {"/secret", "/secret/"}:
                    return self.redirect("/teams/" + team)
                own_case = fields.get("case") if post else parse_qs(url.query).get("case", [""])[0]
                allowed_case = path == "/secret/surveillance" and own_case in surveillance.CASES and role == surveillance.team_role(own_case)
                if not (allowed_case or team == "pe" and path == "/secret/pe-portal" or path == "/secret/logout" or path.startswith("/secret/fonts/")):
                    return self.deny_role(db, user)
            if path in {"/secret/surveillance", "/secret/reports", "/secret/reports/positions.csv"}:
                return self.quarter_workflow(db, user, path, url.query, fields, post)
            if role == "reporting" and path not in {"/secret", "/secret/", "/secret/logout"} and not path.startswith("/secret/fonts/"):
                return self.deny_role(db, user)
            if not post and role == "reporting" and path in {"/secret", "/secret/"}:
                return self.redirect("/reports")
            if post:
                if path == "/secret/logout":
                    with db:
                        db.execute("DELETE FROM sessions WHERE digest=?", (identity,))
                        access_event(db, "Signed out", user["reviewer"], role)
                    return self.redirect("/", ("", 0))
                if path == "/secret/pe-portal":
                    if role not in {"operations", "sponsor", "team-pe"}:
                        return self.deny_role(db, user)
                    try:
                        portal.act(db, user, fields)
                    except runs.ReviewError as error:
                        return self.reply(error.status, finance_views.pe_page(db, role, error.message))
                    return self.redirect("/pe-portal")
                if role == "cfo":
                    return self.deny_role(db, user)
                if path == "/secret/review":
                    return self.review(db, user, fields)
                if path == "/secret/onboarding":
                    pilot = fields.get("pilot")
                    if pilot not in PILOTS:
                        return self.reply(404)
                    try:
                        onboarding.save(db, pilot, user, fields)
                    except runs.ReviewError as error:
                        return self.reply(error.status, dashboard.intake_error(pilot, role, error.message))
                    return self.redirect(f"/onboarding?pilot={pilot}#next-step")
                if path in {"/secret/run/start", "/secret/run/finish"}:
                    pilot = fields.get("pilot", "")
                    if pilot not in PILOTS:
                        return self.reply(404)
                    if role != PILOTS[pilot][1]:
                        return self.deny_role(db, user)
                    try:
                        runs.update(db, pilot, path.rsplit("/", 1)[1], user["reviewer"], fields)
                    except runs.ReviewError as error:
                        return self.reply(error.status, views.run_error(pilot, role, error.message))
                    return self.redirect(PILOTS[pilot][2] + "#closeout")
                return self.reply(404)

            if path.startswith("/secret/fonts/"):
                font = FONTS.get(path.removeprefix("/secret/fonts/"))
                if not font:
                    return self.reply(404)
                return self.reply(200, font.read_bytes(), mime="font/woff2")
            if role == "cfo" and path in {"/secret", "/secret/"}:
                return self.redirect("/positions")
            if path == "/secret/positions":
                if role not in {"cfo", "sponsor"}:
                    return self.deny_role(db, user)
                query = parse_qs(url.query)
                db.execute("BEGIN")
                try:
                    result = finance_views.cfo_page(db, role, query.get("class", [""])[0], query.get("holding", [""])[0])
                except KeyError:
                    return self.reply(404)
                return self.reply(200, result)
            if role == "cfo":
                return self.deny_role(db, user)
            if path == "/secret/pe-portal":
                if role not in {"operations", "sponsor", "team-pe"}:
                    return self.deny_role(db, user)
                return self.reply(200, finance_views.pe_page(db, role))
            if path in {"/secret", "/secret/", "/secret/onboarding"}:
                default = "trades" if role == "operations" else "credit"
                pilot = parse_qs(url.query).get("pilot", [default])[0]
                if pilot not in PILOTS:
                    return self.reply(404)
                data = {key: onboarding.progress(db, key) for key in PILOTS}
                return self.reply(200, dashboard.dashboard(role, pilot, data))
            if path.startswith("/secret/sources/"):
                key = path.removeprefix("/secret/sources/")
                if key in {"q2", "q3", "book", "custody"}:
                    return self.reply(200, views.source(key, role))
                return self.reply(404)
            records = {r["item"]: r for r in db.execute("SELECT * FROM reviews ORDER BY rowid DESC")}
            pilot_runs = {r["pilot"]: r for r in db.execute("SELECT * FROM pilot_runs")}
            pages = {"/secret/credit": views.credit,
                     "/secret/trades": views.trades, "/secret/audit": views.history}
            render = pages.get(path)
            return self.reply(200, render(role, records, pilot_runs)) if render else self.reply(404)

    def team_workflow(self, db, user, path, fields, post):
        role = user["role"]
        key = path.removeprefix("/secret/teams").strip("/")
        if key and key not in feeds.TEAMS:
            return self.reply(404)
        if not any(team_views.visible(role, k) for k in ([key] if key else feeds.TEAMS)):
            return self.deny_role(db, user)
        if not post:
            db.execute("BEGIN")
            return self.reply(200, team_views.workspace(db, role, key) if key else team_views.directory(db, role))
        if not key:
            return self.reply(405, headers=[("Allow", "GET")])
        try:
            feeds.act(db, key, user, fields)
        except runs.ReviewError as error:
            if error.status == 403:
                return self.deny_role(db, user)
            return self.reply(error.status, team_views.workspace(db, role, key, error.message, fields))
        return self.redirect("/teams/" + key)

    def quarter_workflow(self, db, user, path, query, fields, post):
        role = user["role"]
        monitoring = path == "/secret/surveillance"
        allowed = {"credit", "operations", "sponsor"} if monitoring else {"reporting", "sponsor", "cfo"}
        if monitoring and role.startswith("team-"):
            allowed.add(role)  # The dispatcher has checked this case belongs to the team.
        if role not in allowed or post and role == "cfo":
            return self.deny_role(db, user)
        if path.endswith(".csv"):
            if post:
                return self.reply(405, headers=[("Allow", "GET")])
            row = quarter.report(db, "cfo")
            if not row:
                return self.reply(404)
            return self.reply(200, quarter.positions_csv(row), mime="text/csv; charset=utf-8",
                              headers=[("Content-Disposition", f'attachment; filename="lab-{quarter.AS_OF}-v{row["id"]}-positions.csv"')])
        key = fields.get("case", "") if post else parse_qs(query).get("case", [""])[0]
        try:
            if not post:
                db.execute("BEGIN")
                html = quarter_views.monitoring(db, role, key) if monitoring else quarter_views.reporting(db, role)
                return self.reply(200, html)
            if monitoring:
                surveillance.record(db, user, fields)
                return self.redirect("/surveillance?case=" + key)
            quarter.act(db, user, fields)
            return self.redirect("/reports")
        except KeyError:
            return self.reply(404)
        except runs.ReviewError as error:
            if error.status == 403:
                return self.deny_role(db, user)
            if error.status == 404:
                return self.reply(404)
            html = quarter_views.monitoring(db, role, key, error.message) if monitoring else quarter_views.reporting(db, role, error.message)
            return self.reply(error.status, html)

    def deny_role(self, db, user):
        with db:
            access_event(db, "Denied role action", user["reviewer"], user["role"])
        return self.reply(403)

    def review(self, db, user, fields):
        item = fields.get("item", "")
        if item in trade_breaks():
            role, options, target = "operations", views.TRADE_ACTIONS, "/trades"
        elif item in {claim["id"] for claim in credit_claims()}:
            role, options, target = "credit", views.CREDIT_ACTIONS, "/credit"
        else:
            return self.reply(404)
        if user["role"] != role:
            return self.deny_role(db, user)
        note = fields.get("note", "").strip()
        action = fields.get("decision")
        if action not in options or not 1 <= len(note) <= 1000:
            return self.reply(400, views.page("Review incomplete", "<p>Choose a decision and enter a note of up to 1,000 characters.</p>"))
        with db:
            added = db.execute("INSERT INTO reviews(item,reviewer,decision,note) VALUES(?,?,?,?) ON CONFLICT(item) DO NOTHING",
                               (item, user["reviewer"], action, note)).rowcount
        if not added:
            return self.reply(409, views.page("Already reviewed", '<p>This item already has a recorded decision.</p><a href="/secret/audit">Read review history</a>'))
        self.redirect(target + "#" + item)

    do_GET = route
    do_POST = route


def serve(path, port, demo=False):
    initialize(path)
    with ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        server.db_path = path
        print(f"Lab listening on 127.0.0.1:{server.server_port}", flush=True)
        if demo:
            print(f"Open http://127.0.0.1:{server.server_port}/secret and enter a role's single-use code.")
            with closing(database(path)) as db:
                for role, label in views.ROLES.items():
                    print(f"{label}: {issue(db, 'Demo ' + label, role)}")
            print(f"To re-enter a role, issue a fresh code with lab.py --db {path} invite ROLE 'Demo reviewer'.", flush=True)
        server.serve_forever()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("serve").add_argument("--port", type=int, default=4175)
    commands.add_parser("demo", help="Start a disposable Lab and issue one invitation per role").add_argument("--port", type=int, default=0)
    invite = commands.add_parser("invite")
    invite.add_argument("role", choices=views.ROLES)
    invite.add_argument("reviewer", help="Synthetic reviewer name")
    commands.add_parser("revoke").add_argument("reviewer")
    commands.add_parser("access-log", help="List local access events in chronological order")
    args = parser.parse_args()
    os.umask(0o077)
    if args.command == "demo":
        with TemporaryDirectory(prefix="portfolio-beach-demo-") as tmp:
            serve(Path(tmp) / "lab.sqlite", args.port, demo=True)
    elif args.command == "serve":
        serve(args.db, args.port)
    else:
        initialize(args.db)
        with closing(database(args.db)) as db:
            if args.command == "invite":
                print(issue(db, args.reviewer, args.role))
            elif args.command == "revoke":
                revoke(db, args.reviewer)
            else:
                for row in db.execute("SELECT at,event,reviewer,role FROM access_events ORDER BY id"):
                    print(json.dumps(dict(row)))


if __name__ == "__main__":
    main()
