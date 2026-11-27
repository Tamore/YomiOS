import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
import reference_documents as library

class LibraryTests(unittest.TestCase):
    def test_rename_move_and_remove_preserve_other_documents(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(library,'ROOT',Path(temp)), patch.object(library,'DB',Path(temp)/'index.db'):
            app=FastAPI(); app.include_router(library.router); client=TestClient(app)
            identity=client.post('/api/references',content=b'Queues store tasks.',headers={'x-file-name':'sample.txt'}).json()['id']
            other=client.post('/api/references',content=b'Other source.',headers={'x-file-name':'other.txt'}).json()['id']
            client.post('/api/references/folders',json={'name':'Original'})
            client.put('/api/references/'+identity+'/folder',json={'name':'Original'})
            self.assertEqual(client.put('/api/references/folders/manage?old=Original',json={'name':'Renamed'}).status_code,200)
            client.put('/api/references/'+identity+'/name',json={'name':'Queue notes.txt'})
            docs=client.get('/api/references').json()
            self.assertTrue(any(d['name']=='Queue notes.txt' and d['folder']=='Renamed' for d in docs))
            client.delete('/api/references/folders/manage?name=Renamed')
            self.assertTrue(all(d['folder'] is None for d in client.get('/api/references').json()))
            client.delete('/api/references/'+identity)
            self.assertEqual([d['id'] for d in client.get('/api/references').json()],[other])
            with library.connect() as conn:
                self.assertEqual(conn.execute('SELECT count(*) FROM removed_documents').fetchone()[0],1)

if __name__=='__main__': unittest.main()
