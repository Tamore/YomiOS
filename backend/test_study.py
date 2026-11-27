import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, AsyncMock
from fastapi import FastAPI
from fastapi.testclient import TestClient
from reportlab.pdfgen.canvas import Canvas
import study

class StudyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = patch.object(study, 'ROOT', Path(self.temp.name))
        self.root.start()
        app = FastAPI(); app.include_router(study.router)
        self.client = TestClient(app)
    def tearDown(self):
        self.root.stop(); self.temp.cleanup()
    def video(self):
        r = self.client.post('/api/study/youtube', json={'url':'https://youtu.be/abcdefghijk','transcript':'0:05 A queue processes work in order.\n0:20 Workers take tasks from the queue.'})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()
    def test_pdf_pagination_and_progress(self):
        out = io.BytesIO(); canvas = Canvas(out)
        for i in range(55):
            canvas.drawString(30, 700, f'Page {i+1}: distributed computing lesson.'); canvas.showPage()
        canvas.save()
        r = self.client.post('/api/study/pdf', content=out.getvalue(), headers={'x-file-name':'Test.pdf'})
        self.assertEqual(r.status_code, 200, r.text)
        c = r.json(); base = '/api/study/' + c['id']
        self.assertEqual(c['processed_pages'], 50)
        self.client.put(base+'/progress', json={'current':0,'notes':'Remember queues','completed':True,'title':'My lesson'})
        c = self.client.post(base+'/more-pages').json()
        self.assertEqual(c['processed_pages'], 55)
        self.assertEqual(c['lessons'][0]['notes'], 'Remember queues')
        self.assertTrue(self.client.get(base).json()['lessons'][0]['completed'])
        self.assertEqual(self.client.post(base+'/more-pages').status_code, 400)
    def test_quiz_grading_and_persistence(self):
        c = self.video(); base = '/api/study/' + c['id']
        generated = {'explanation':'A queue holds work until a worker can process it. This lesson uses the supplied transcript.', 'key_points':['Queues store work.'], 'quiz':[{'question':f'Question {i}', 'options':['queue','tree','graph','stack'], 'answer':0,'explanation':'The source describes a queue.','source':'0:05'} for i in range(3)]}
        with patch.object(study, 'generate', AsyncMock(return_value=generated)) as mock:
            r = self.client.post(base+'/lesson', json={'index':0})
            self.assertEqual(r.status_code, 200, r.text)
            self.assertFalse(mock.call_args.args[1])
        self.assertNotIn('answer', r.json()['lessons'][0]['generated']['quiz'][0])
        self.assertEqual(self.client.post(base+'/quiz', json={'index':0,'answers':[0]}).status_code, 400)
        score = self.client.post(base+'/quiz', json={'index':0,'answers':[0,1,0]}).json()
        self.assertEqual(score['score'], 2)
        self.assertEqual(self.client.get(base).json()['lessons'][0]['attempts'][0]['score'], 2)
    def test_bad_sources_and_captions(self):
        self.assertEqual(self.client.post('/api/study/pdf', content=b'bad', headers={'x-file-name':'bad.pdf'}).status_code, 422)
        self.assertEqual(self.client.post('/api/study/youtube', json={'url':'http://localhost/private'}).status_code, 400)
        with patch.object(study, 'fetch_captions', side_effect=RuntimeError('blocked')):
            self.assertEqual(self.client.post('/api/study/youtube', json={'url':'https://youtu.be/abcdefghijk'}).status_code, 422)
        c = self.video()
        with patch.object(study, 'generate', AsyncMock(return_value={'garbage':True})):
            self.assertEqual(self.client.post('/api/study/'+c['id']+'/lesson', json={'index':0}).status_code, 502)
        self.assertIsNone(self.client.get('/api/study/'+c['id']).json()['lessons'][0]['generated'])

    def test_tutor_sources_and_saved_discussion(self):
        c = self.video(); base = '/api/study/' + c['id']
        with patch.object(study, 'generate', AsyncMock(return_value={'answer':'A queue stores tasks for workers.', 'sources':['0:05']})) as mock:
            r = self.client.post(base+'/ask', json={'index':0,'question':'What is a queue?'})
            self.assertEqual(r.status_code, 200, r.text)
            self.assertFalse(mock.call_args.args[1])
        self.assertEqual(len(self.client.get(base).json()['lessons'][0]['discussion']), 1)
        with patch.object(study, 'generate', AsyncMock(return_value={'answer':'Made up.', 'sources':['Page 999']})):
            self.assertEqual(self.client.post(base+'/ask', json={'index':0,'question':'Explain'}).status_code, 502)
        self.assertEqual(len(self.client.get(base).json()['lessons'][0]['discussion']), 1)

    def test_generation_preserves_concurrent_notes(self):
        c = self.video(); base = '/api/study/' + c['id']
        async def response(*args):
            study.progress(c['id'], study.Progress(current=0, notes='Saved while tutor is thinking', completed=True, title='Queues'))
            return {'answer':'A queue holds tasks.', 'sources':['0:05']}
        with patch.object(study, 'generate', response):
            self.assertEqual(self.client.post(base+'/ask', json={'index':0,'question':'Explain'}).status_code, 200)
        lesson = self.client.get(base).json()['lessons'][0]
        self.assertEqual(lesson['notes'], 'Saved while tutor is thinking')
        self.assertTrue(lesson['completed'])

    def test_blank_pdf_and_caption_success(self):
        out = io.BytesIO(); canvas = Canvas(out); canvas.showPage(); canvas.save()
        self.assertEqual(self.client.post('/api/study/pdf', content=out.getvalue(), headers={'x-file-name':'scan.pdf'}).status_code, 422)
        with patch.object(study, 'fetch_captions', return_value=([{'text':'A queue stores tasks.', 'start':12, 'label':'0:12'}], True)):
            r = self.client.post('/api/study/youtube', json={'url':'https://youtu.be/abcdefghijk'})
            self.assertEqual(r.status_code, 200, r.text)
            self.assertTrue(r.json()['automatic_captions'])
            self.assertEqual(r.json()['lessons'][0]['sources'][0]['start'], 12)

if __name__ == '__main__': unittest.main()
