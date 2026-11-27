"""Bounded public downloads. Downloaded files are stored, never executed."""
import asyncio
import hashlib
import re
from email.message import Message
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

from bs4 import BeautifulSoup
from config import safe_http_get
import reference_documents as library

FILE_TYPES = {'.pdf', '.docx', '.txt', '.md', '.csv', '.xlsx', '.pptx', '.epub',
              '.zip', '.json', '.png', '.jpg', '.jpeg', '.mp3', '.mp4', '.wav', '.exe', '.msi'}


def destination(text):
    match = re.search(r'\bfolder\s+["“]([^"”]+)["”]', text, re.I)
    if not match:
        match = re.search(r'\b(?:in|into|to)\s+(?:my\s+|the\s+)?["“]?([^"”\n.,]+?)["”]?\s+folder\b', text, re.I)
    return library.folder_name(match[1] if match else 'Downloads')


def matches(text):
    return bool(re.search(r'\b(download|fetch|grab)\b|\b(?:save|import)\b.*\b(?:file|pdf|document|zip|ebook|e-book)\b', text, re.I))


def filename(response, url):
    header = Message()
    header['Content-Disposition'] = response.headers.get('content-disposition', '')
    name = header.get_filename() or unquote(urlsplit(url).path).rsplit('/', 1)[-1] or 'download.bin'
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', name).strip(' .')[:180] or 'download.bin'
    if response.content.startswith(b'%PDF-') and not name.lower().endswith('.pdf'):
        name += '.pdf'
    return name


async def save_response(response, url, folder):
    response.raise_for_status()
    if 'html' in response.headers.get('content-type', '').lower():
        raise ValueError('The link returned a web page, not a file (it may require sign-in).')
    data = response.content
    if not data or len(data) > library.LIMIT:
        raise ValueError('Files must be nonempty and at most 20 MB.')
    name = filename(response, url)
    body = ''
    status = 'Stored only; this file type is not indexed for study.'
    if Path(name).suffix.lower() in {'.pdf', '.docx', '.txt', '.md'}:
        try:
            body = await asyncio.to_thread(library.extract, name, data)
            status = 'Ready for study.'
        except Exception:
            status = 'Stored only; text extraction failed or OCR is needed.'
    identity = hashlib.sha256(data).hexdigest()
    # Content-addressed, inert filename: remote names can never select a disk path.
    target = library.ROOT / (identity + '.download')
    if not target.exists():
        target.write_bytes(data)
    with library.connect() as conn:
        conn.execute('INSERT OR IGNORE INTO folders VALUES(?)', (folder,))
        conn.execute('INSERT OR IGNORE INTO documents(id,name,text,size) VALUES(?,?,?,?)',
                     (identity, name, body, len(data)))
        conn.execute('INSERT OR REPLACE INTO filing VALUES(?,?,?)', (identity, folder, url))
    return {'id': identity, 'name': name, 'status': status, 'source': url}


async def collect(text, url, folder=None):
    folder = library.folder_name(folder) if folder else destination(text)
    try:
        response = await safe_http_get(url, timeout=30, max_bytes=library.LIMIT)
        response.raise_for_status()
        html = 'html' in response.headers.get('content-type', '').lower() or response.content.lstrip().lower().startswith((b'<!doctype html', b'<html'))
        if not html:
            choices = [(url, response)]
        else:
            links = {}
            for a in BeautifulSoup(response.content, 'html.parser').select('a[href]'):
                href = urljoin(str(response.url), a['href']).split('#')[0]
                if urlsplit(href).scheme not in {'http', 'https'}:
                    continue
                if Path(urlsplit(href).path).suffix.lower() in FILE_TYPES or a.has_attr('download'):
                    links[href] = a.get_text(' ', strip=True) or unquote(urlsplit(href).path).rsplit('/', 1)[-1]
            if not links:
                return {'reply': 'No downloadable file links found on this page. Give me a direct file link; sign-in and JavaScript-only downloads are not supported yet.', 'error': True}
            if len(links) != 1:
                # Never guess which of several documents the user intended.
                candidates = '\n'.join(f'- {label}: {href}' for href, label in list(links.items())[:15])
                return {'reply': 'I found several files. Send the direct link for the one you want, or download them individually:\n' + candidates,
                        'tool_used': 'file_discovery', 'data': {'sources': list(links)[:15]}}
            link = next(iter(links))
            choices = [(link, await safe_http_get(link, timeout=30, max_bytes=library.LIMIT))]
        saved = [await save_response(res, source, folder) for source, res in choices]
        return {'reply': f"Saved {saved[0]['name']} in Documents → {folder}. {saved[0]['status']}",
                'tool_used': 'file_download', 'data': {'files': saved, 'sources': [s['source'] for s in saved]}}
    except Exception as exc:
        return {'reply': f'Could not download the file: {exc}', 'error': True}
