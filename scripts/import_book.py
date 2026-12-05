"""마크다운 원고 한 권을 장별로 나눠 Supabase(CMSmosis)에 넣는다.

원고 형식: '## 1. 장 제목' 으로 장을 나눈다. 첫 '## N.' 앞의 머리말과 차례는 넣지 않는다.

사용법:
  python3 scripts/import_book.py 원고.md --id byeolyong-1 --title "별이 떨어진 밤" \
      --author "별용지기 1권" --summary "..." --emoji 🐉 --color "#2E3A8C" --sort 0

같은 --id 로 다시 실행하면 그 책의 장을 모두 지우고 새로 넣는다(원고를 고친 뒤 다시 넣기용).

그림: illustrations/<id>/ 폴더에 chNN.webp(또는 .png/.jpg)가 있으면 Supabase Storage(story-images 버킷)에
올리고, 그 장의 [그림] 자리를 그 그림으로 바꾼다. cover.* 가 있으면 표지로 쓴다. 원고 파일 자체는 건드리지 않는다.
"""
import argparse
import json
import mimetypes
import os
import urllib.error
import urllib.request
import re
import secrets
import subprocess
import sys
import tempfile

PROJECT_REF = "dlpbqwyvuacazeqwvyok"  # CMSmosis


def q(s: str) -> str:
    """SQL 문자열을 원고 내용과 절대 겹치지 않는 달러 따옴표로 감싼다."""
    tag = "t" + secrets.token_hex(6)
    return f"${tag}${s}${tag}$"


def split_chapters(text: str):
    parts = re.split(r"^##\s+(\d+)\.\s+(.+?)\s*$", text, flags=re.M)
    chapters = []
    for i in range(1, len(parts), 3):
        body = parts[i + 2].strip()
        body = re.sub(r"\n-{3,}\s*$", "", body).strip()  # 장 끝의 구분선은 버린다
        chapters.append((parts[i + 1].strip(), body))
    return chapters


SUPABASE_URL = f"https://{PROJECT_REF}.supabase.co"
BUCKET = "story-images"
ILLUST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "illustrations")
_secret = None


def secret_key():
    """관리자 키는 파일에 저장하지 않고, 실행할 때마다 Supabase CLI로 받아 온다."""
    global _secret
    if _secret is None:
        out = subprocess.run(
            ["supabase", "projects", "api-keys", "--project-ref", PROJECT_REF, "-o", "json"],
            capture_output=True, text=True, check=True,
        ).stdout
        # Storage는 JWT 형식 키가 필요해서 service_role 키를 쓴다.
        _secret = next(k["api_key"] for k in json.loads(out) if k.get("name") == "service_role")
    return _secret


def storage(method, path, data=None, ctype="application/json", extra=None):
    req = urllib.request.Request(f"{SUPABASE_URL}/storage/v1/{path}", data=data, method=method)
    req.add_header("apikey", secret_key())
    req.add_header("Authorization", f"Bearer {secret_key()}")
    req.add_header("Content-Type", ctype)
    for k, v in (extra or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def ensure_bucket():
    body = json.dumps({"id": BUCKET, "name": BUCKET, "public": True}).encode()
    code, msg = storage("POST", "bucket", body)
    if code not in (200, 201) and b"already exists" not in msg and b"Duplicate" not in msg:
        sys.exit(f"버킷을 만들지 못했어요: {code} {msg[:200]!r}")


def upload_image(book_id: str, name: str):
    """illustrations/<id>/<name>.* 가 있으면 Storage에 올리고 공개 주소를 돌려준다."""
    for ext in ("webp", "png", "jpg", "jpeg"):
        local = os.path.join(ILLUST, book_id, f"{name}.{ext}")
        if not os.path.exists(local):
            continue
        key = f"{book_id}/{name}.{ext}"
        ctype = mimetypes.guess_type(local)[0] or "image/webp"
        code, msg = storage("POST", f"object/{BUCKET}/{key}", open(local, "rb").read(), ctype,
                            {"x-upsert": "true", "cache-control": "3600"})
        if code not in (200, 201):
            sys.exit(f"그림을 올리지 못했어요({key}): {code} {msg[:200]!r}")
        # 그림을 바꿔 다시 올렸을 때 옛 그림이 남지 않도록 파일 크기·시각으로 꼬리표를 단다.
        v = int(os.path.getmtime(local))
        return f"{SUPABASE_URL}/storage/v1/object/public/{BUCKET}/{key}?v={v}"
    return None


def attach_image(body: str, src):
    """장의 첫 [그림] 자리를 실제 그림으로 바꾼다. 설명은 그림의 대체 글로 남긴다."""
    if not src:
        return body
    return re.sub(r"^\[그림\]\s*(.*)$", lambda m: f"![{m.group(1)}]({src})", body, count=1, flags=re.M)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("path")
    ap.add_argument("--id", required=True)
    ap.add_argument("--title", required=True)
    ap.add_argument("--author", default="")
    ap.add_argument("--summary", default="")
    ap.add_argument("--emoji", default="📖")
    ap.add_argument("--color", default="#5B7CFA")
    ap.add_argument("--sort", type=int, default=0)
    ap.add_argument("--folder", default="kids", choices=["kids", "teen"], help="책장 폴더: kids(어린이) / teen(청소년)")
    ap.add_argument("--no-pictures", action="store_true", help="본문 그림과 [그림] 자리를 모두 빼고 표지만 쓴다")
    ap.add_argument("--dry-run", action="store_true", help="DB에 넣지 않고 장 목록만 보여 준다")
    a = ap.parse_args()

    chapters = split_chapters(open(a.path, encoding="utf-8").read())
    if not chapters:
        sys.exit("'## 1. 제목' 형식의 장을 찾지 못했어요.")
    has_images = os.path.isdir(os.path.join(ILLUST, a.id)) and not a.dry_run
    if has_images:
        ensure_bucket()
    find = (lambda name: upload_image(a.id, name)) if has_images else (lambda name: None)
    cover = find("cover")
    for i, (t, b) in enumerate(chapters):
        if a.no_pictures:
            img = None
            b = re.sub(r"\n*^\[그림\][^\n]*\n?", "\n", b, flags=re.M).strip() + "\n"
            chapters[i] = (t, b)
        else:
            img = find(f"ch{i + 1:02d}")
            chapters[i] = (t, attach_image(b, img))
        print(f"{i + 1:>2}. {t}  ({len(b)}자){'  🖼' if img else ''}")
    print(f"표지: {'그림' if cover else '없음(색+이모지)'}")
    if a.dry_run:
        return

    sql = [
        "begin;",
        f"""insert into public.story_books (id, title, author, summary, cover_color, cover_emoji, cover_image, sort, folder)
values ({q(a.id)}, {q(a.title)}, {q(a.author)}, {q(a.summary)}, {q(a.color)}, {q(a.emoji)}, {q(cover) if cover else 'null'}, {a.sort}, {q(a.folder)})
on conflict (id) do update set title = excluded.title, author = excluded.author, summary = excluded.summary,
  cover_color = excluded.cover_color, cover_emoji = excluded.cover_emoji, cover_image = excluded.cover_image,
  sort = excluded.sort, folder = excluded.folder;""",
        f"delete from public.story_chapters where book_id = {q(a.id)};",
    ]
    for i, (t, b) in enumerate(chapters):
        sql.append(
            f"insert into public.story_chapters (book_id, idx, title, body) values ({q(a.id)}, {i}, {q(t)}, {q(b)});"
        )
    sql.append("commit;")

    with tempfile.NamedTemporaryFile("w", suffix=".sql", encoding="utf-8", delete=False) as f:
        f.write("\n".join(sql))
    r = subprocess.run(
        ["supabase", "db", "query", "--linked", "--project-ref", PROJECT_REF, "-f", f.name],
        capture_output=True, text=True,
    )
    if r.returncode != 0 or '"error"' in r.stdout:
        sys.exit(r.stdout + r.stderr)
    print(f"✓ '{a.title}' {len(chapters)}개 장을 넣었어요.")


if __name__ == "__main__":
    main()
