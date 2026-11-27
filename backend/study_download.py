"""Read the official JLPT index and collect a same-edition vocabulary/answers pair."""
import asyncio
import hashlib
import re
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup
from config import safe_http_get
import reference_documents as library


def official(url):
    parts = urlsplit(url)
    return parts.scheme == "https" and parts.hostname in {"jlpt.jp", "www.jlpt.jp"}


def matches(text, url):
    return (official(url) and re.search(r"\bn[1-5]\b", text, re.I)
            and re.search(r"\bvocab(?:ulary)?\b", text, re.I)
            and re.search(r"\banswers?\b", text, re.I)
            and re.search(r"\b(save|download|import|fetch|get|grab)\b", text, re.I))


async def collect(text, index):
    level = re.search(r"\bN[1-5]\b", text, re.I)[0].upper()
    year = "2012" if re.search(r"\b2012\b|\bvol(?:ume)?\.?\s*1\b", text, re.I) else "2018"
    named = re.search(r'\bfolder\s+["“]([^"”]+)["”]', text, re.I)
    folder = library.folder_name(named[1] if named else f"Japanese {level}")
    try:
        page = await safe_http_get(index)
        page.raise_for_status()
        links = {}
        for anchor in BeautifulSoup(page.content, "html.parser").select("a[href]"):
            url = urljoin(str(page.url), anchor["href"])
            if not official(url):
                continue
            for suffix, label in (("V", "Vocabulary"), ("answer", "Answers")):
                if urlsplit(url).path == f"/samples/sample{year}/pdf/{level}{suffix}.pdf":
                    links[label] = url
        if len(links) != 2:
            return {"reply": f"I couldn't find both {year} {level} PDFs on that page. Please use the JLPT workbook index.", "error": True}
        docs = []
        for label, url in links.items():
            response = await safe_http_get(url, timeout=30)
            response.raise_for_status()
            data = response.content
            if not data.startswith(b"%PDF-") or len(data) > library.LIMIT:
                raise ValueError("The download is not a supported PDF.")
            name = f"JLPT {level} {year} - {label}.pdf"
            try:
                body = await asyncio.to_thread(library.extract, name, data)
            except ValueError as exc:
                if "Scanned PDFs need OCR" not in str(exc):
                    raise
                body = ""
            docs.append((hashlib.sha256(data).hexdigest(), name, body, data, url))
        with library.connect() as conn:
            conn.execute("INSERT OR IGNORE INTO folders VALUES(?)", (folder,))
            for identity, name, body, data, url in docs:
                target = library.ROOT / (identity + ".pdf")
                if not target.exists():
                    target.write_bytes(data)
                conn.execute("INSERT OR IGNORE INTO documents(id,name,text,size) VALUES(?,?,?,?)",
                             (identity,name,body,len(data)))
                conn.execute("INSERT OR REPLACE INTO filing VALUES(?,?,?)", (identity,folder,url))
        note = " Some pages need OCR before text study." if any(not d[2] for d in docs) else ""
        return {"reply": f"Saved the JLPT {level} vocabulary PDF and its {year} workbook answer key in Documents → {folder}." + note,
                "tool_used": "study_download", "data": {"sources": list(links.values())}}
    except Exception as exc:
        return {"reply": f"Could not import the JLPT pair: {exc}", "error": True}
