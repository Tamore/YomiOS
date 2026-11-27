import asyncio
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, AsyncMock
import httpx
import gzip
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
import file_download as download
import reference_documents as library
import config


def response(url, data, kind='application/octet-stream', **headers):
    return httpx.Response(200, content=data, headers={'content-type': kind, **headers}, request=httpx.Request('GET', url))


class DownloadTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.patches = [patch.object(library, 'ROOT', root), patch.object(library, 'DB', root / 'index.db')]
        for p in self.patches: p.start()

    async def asyncTearDown(self):
        for p in self.patches: p.stop()
        self.tmp.cleanup()

    async def test_direct_file_saved_readable_and_duplicate_free(self):
        url = 'https://example.org/lesson.txt'
        with patch.object(download, 'safe_http_get', AsyncMock(return_value=response(url, b'Japanese lesson', 'text/plain'))):
            for _ in range(2):
                result = await download.collect('download this into my Japanese N5 folder', url)
                self.assertEqual(result['tool_used'], 'file_download')
        docs = library.list_documents()
        self.assertEqual(len(docs), 1)
        self.assertEqual(docs[0]['folder'], 'Japanese N5')
        self.assertEqual(docs[0]['characters'], 15)

    async def test_multiple_links_require_selection(self):
        url = 'https://example.org/books'
        data = b'<a href="one.pdf">One</a><a href="two.pdf">Two</a>'
        with patch.object(download, 'safe_http_get', AsyncMock(return_value=response(url, data, 'text/html'))) as fetch:
            result = await download.collect('download the book', url)
        self.assertEqual(result['tool_used'], 'file_discovery')
        self.assertEqual(fetch.await_count, 1)
        self.assertEqual(library.list_documents(), [])

    async def test_single_relative_link_and_binary_storage(self):
        url = 'https://example.org/books/'
        replies = [response(url, b'<a href="data.zip">Archive</a>', 'text/html'), response(url+'data.zip', b'PK-test')]
        with patch.object(download, 'safe_http_get', AsyncMock(side_effect=replies)) as fetch:
            result = await download.collect('download', url)
        self.assertEqual(fetch.await_args.args[0], url+'data.zip')
        self.assertIn('Stored only', result['reply'])
        self.assertEqual(library.list_documents()[0]['characters'], 0)

    async def test_failure_never_reports_success(self):
        with patch.object(download, 'safe_http_get', AsyncMock(side_effect=ValueError('Blocked private address'))):
            result = await download.collect('download', 'http://127.0.0.1/private')
        self.assertTrue(result['error'])
        self.assertEqual(library.list_documents(), [])

    def test_remote_filename_cannot_escape_storage(self):
        r = response('https://example.org/file', b'test', **{'content-disposition': 'attachment; filename="../../evil.exe"'})
        self.assertNotIn('/', download.filename(r, str(r.url)))

    async def test_stream_decodes_once_and_enforces_decoded_size(self):
        client = httpx.AsyncClient
        transport = httpx.MockTransport(lambda req: httpx.Response(200, content=gzip.compress(b'hello world'), headers={'content-encoding': 'gzip'}, request=req))
        with patch.object(config, '_public_address', return_value='93.184.216.34'), patch.object(config.httpx, 'AsyncClient', side_effect=lambda **kw: client(transport=transport, **kw)):
            result = await config.safe_http_get('https://example.org/file', max_bytes=20)
            self.assertEqual(result.content, b'hello world')
            with self.assertRaisesRegex(ValueError, 'size limit'):
                await config.safe_http_get('https://example.org/file', max_bytes=5)

if __name__ == '__main__': unittest.main()
