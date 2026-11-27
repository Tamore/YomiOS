import { useEffect, useState } from 'react';
import './study.css';

type Source = { label: string; text: string; start?: number };
type Question = { question: string; options: string[]; source: string };
type Attempt = { score: number; total: number; feedback: { correct: boolean; answer: number; explanation: string; source: string }[] };
type Discussion = { question: string; answer: string; sources: string[]; created_at: string };
type Lesson = { id: string; title: string; notes: string; completed: boolean; sources: Source[]; attempts: Attempt[]; discussion?: Discussion[]; generated: null | { explanation: string; key_points: string[]; quiz: Question[] } };
type Course = { id: string; title: string; kind: string; goal: string; level: string; language: string; minutes: number; current: number; lessons: Lesson[]; url?: string; total_pages?: number; processed_pages?: number; unreadable_pages?: number[] };
type Card = { id: string; title: string; completed: number; total: number };
const API = 'http://127.0.0.1:8765/api/study';
async function api(path = '', method = 'GET', data?: unknown) {
  const response = await fetch(API + path, { method, ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }) });
  const result = await response.json();
  if (response.status === 404 && result.detail === 'Not Found') throw new Error('The Study service has not loaded yet. Restart the Yomi backend, then refresh this page. Your saved data is unchanged.');
  if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : 'Please check your inputs and try again.');
  return result;
}
export default function Study() {
  const [cards, setCards] = useState<Card[]>([]);
  const [course, setCourse] = useState<Course | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const [url, setUrl] = useState(''), [transcript, setTranscript] = useState(''), [captionLanguage, setCaptionLanguage] = useState('en');
  const [cloud, setCloud] = useState(false), [answers, setAnswers] = useState<number[]>([]), [attempt, setAttempt] = useState<Attempt | null>(null);
  const [dirty, setDirty] = useState(false);
  const [tutorQuestion, setTutorQuestion] = useState('');
  const [tutorCloud, setTutorCloud] = useState(false);
  const [asking, setAsking] = useState(false);
  const lesson = course?.lessons[course.current];
  const refresh = async () => setCards(await api());
  useEffect(() => { refresh().catch(e => setMessage(e.message)); }, []);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage('');
    try { await action(); } catch (e) { setMessage(e instanceof Error ? e.message : 'Something went wrong. Please retry.'); }
    finally { setBusy(false); }
  }
  async function save() {
    if (!course || !lesson) return;
    await api(`/${course.id}/settings`, 'PUT', { goal: course.goal, level: course.level, language: course.language, minutes: course.minutes });
    await api(`/${course.id}/progress`, 'PUT', { current: course.current, notes: lesson.notes, completed: lesson.completed, title: lesson.title });
    setDirty(false);
  }
  function editLesson(changes: Partial<Lesson>) {
    if (!course) return;
    setCourse({ ...course, lessons: course.lessons.map((item, i) => i === course.current ? { ...item, ...changes } : item) }); setDirty(true);
  }
  function select(c: Course) { setCourse(c); setAnswers([]); setAttempt(null); setDirty(false); setTutorQuestion(''); }
  async function askTutor() {
    if (!course || !lesson || !tutorQuestion.trim() || busy) return;
    await run(async () => {
      setAsking(true);
      try {
        await save();
        const entry: Discussion = await api(`/${course.id}/ask`, 'POST', { index: course.current, question: tutorQuestion.trim(), allow_cloud: tutorCloud });
        // Use the returned entry immediately; a second network request should
        // not turn a successfully saved answer into an apparent failure.
        setCourse(current => current?.id === course.id ? { ...current, lessons: current.lessons.map(item => item.id === lesson.id ? { ...item, discussion: [...(item.discussion || []), entry].slice(-30) } : item) } : current);
        setTutorQuestion('');
      } finally { setAsking(false); }
    });
  }
  return <section className="study-page" aria-label="Study workspace">
    <header><p className="study-eyebrow">YOUR LOCAL STUDY SPACE</p><h1>Learn from your material</h1><p>Build lessons from a PDF or a YouTube transcript, practise with quizzes, and pick up where you left off.</p></header>
    {message && <p className="study-message" role="alert">{message}</p>}
    {busy && <p role="status">Working… Your saved material stays here.</p>}
    <fieldset disabled={busy} className="study-controls">
      <div className="study-imports">
        <section className="study-panel"><h2>Start with a PDF</h2><p>Up to 20 MB and 300 pages. Start with the first 50 pages, then add more when you’re ready. Scans need searchable text.</p>
          <label className="study-file">Choose PDF<input type="file" accept="application/pdf,.pdf" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; void run(async () => {
            if (file.size > 20 * 1024 * 1024) throw new Error('Choose a PDF smaller than 20 MB.');
            await save(); const response = await fetch(API + '/pdf', { method: 'POST', headers: { 'x-file-name': encodeURIComponent(file.name) }, body: file });
            const result = await response.json(); if (!response.ok) throw new Error(result.detail); select(result); await refresh();
          }); }} /></label>
        </section>
        <section className="study-panel"><h2>Study a YouTube video</h2><p>Uses captions, not visual footage. Diagrams and demonstrations may need you to watch the video.</p>
          <label>Video link<input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" /></label>
          <label>Caption language<select value={captionLanguage} onChange={e => setCaptionLanguage(e.target.value)}><option value="en">English</option><option value="ja">Japanese</option><option value="hi">Hindi</option></select></label>
          <details><summary>Paste a transcript instead</summary><textarea aria-label="Video transcript" value={transcript} onChange={e => setTranscript(e.target.value)} placeholder="Paste captions here, optionally with timestamps." /></details>
          <button disabled={!url.trim()} onClick={() => void run(async () => { await save(); select(await api('/youtube', 'POST', { url, transcript, language: captionLanguage })); await refresh(); })}>Create study plan</button>
        </section>
      </div>
      <div className="study-layout"><aside className="study-panel"><h2>Your courses</h2>{!cards.length && <p>Your first course will appear here.</p>}{cards.map(card => <button className="study-course" key={card.id} aria-pressed={course?.id === card.id} onClick={() => void run(async () => { await save(); select(await api('/' + card.id)); })}><strong>{card.title}</strong><span>{card.completed} / {card.total} lessons completed</span></button>)}</aside>
      {course && lesson ? <main className="study-panel">
        <h2>{course.title}</h2>
        {course.kind === 'pdf' ? <p>{course.processed_pages} of {course.total_pages} pages imported. {Boolean(course.unreadable_pages?.length) && `${course.unreadable_pages!.length} pages had no extractable text.`}</p> : <p>Transcript-based course · <a href={course.url} target="_blank" rel="noreferrer">Open original video</a></p>}
        {(course.processed_pages || 0) < (course.total_pages || 0) && <button onClick={() => void run(async () => { await save(); select(await api(`/${course.id}/more-pages`, 'POST')); await refresh(); })}>Add next 50 pages</button>}
        <details><summary>Study preferences</summary><label>What do you want to learn?<input value={course.goal} maxLength={500} onChange={e => { setCourse({ ...course, goal: e.target.value }); setDirty(true); }} /></label>
          <div className="study-row"><label>Level<select value={course.level} onChange={e => { setCourse({ ...course, level: e.target.value }); setDirty(true); }}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label><label>Lesson language<input value={course.language} onChange={e => { setCourse({ ...course, language: e.target.value }); setDirty(true); }} /></label><label>Minutes<input type="number" min={5} max={180} value={course.minutes} onChange={e => { setCourse({ ...course, minutes: Number(e.target.value) }); setDirty(true); }} /></label></div><p>Preferences apply to lessons you haven’t generated yet.</p>
        </details>
        <label>Lesson<select value={course.current} onChange={e => { const index = Number(e.target.value); void run(async () => { await save(); const next = course.lessons[index]; const c = await api(`/${course.id}/progress`, 'PUT', { current: index, notes: next.notes, completed: next.completed, title: next.title }); select(c); }); }}>{course.lessons.map((item, i) => <option key={item.id} value={i}>{item.completed ? '✓ ' : ''}{item.title}</option>)}</select></label>
        <label>Lesson title<input value={lesson.title} maxLength={180} onChange={e => editLesson({ title: e.target.value })} /></label>
        <details><summary>Read source excerpts</summary>{lesson.sources.map((source, i) => <article key={i}><h3>{source.start !== undefined && course.url ? <a target="_blank" rel="noreferrer" href={`${course.url}&t=${Math.floor(source.start)}s`}>{source.label}</a> : source.label}</h3><p className="study-prose">{source.text}</p></article>)}</details>
        {!lesson.generated ? <><label className="study-check"><input type="checkbox" checked={cloud} onChange={e => setCloud(e.target.checked)} />Allow configured cloud AI for lesson generation</label><p>{cloud ? 'Lesson excerpts and preferences may be sent to your configured AI provider.' : 'Uses local Ollama. Sources, notes, and progress are saved on this computer.'}</p><button onClick={() => void run(async () => { await save(); select(await api(`/${course.id}/lesson`, 'POST', { index: course.current, allow_cloud: cloud })); })}>Generate lesson and quiz</button></> : <>
          <h3>Your lesson</h3><p className="study-prose">{lesson.generated.explanation}</p><ul>{lesson.generated.key_points.map((point, i) => <li key={i}>{point}</li>)}</ul>
          <h3>Check your understanding</h3>{lesson.generated.quiz.map((q, i) => <fieldset className="study-question" key={i}><legend>{i + 1}. {q.question}</legend>{q.options.map((option, j) => <label className="study-check" key={j}><input type="radio" name={`question-${lesson.id}-${i}`} checked={answers[i] === j} onChange={() => { setAnswers(old => { const next = [...old]; next[i] = j; return next; }); setAttempt(null); }} />{option}</label>)}{attempt && <p>{attempt.feedback[i].correct ? 'Correct.' : `Correct answer: ${q.options[attempt.feedback[i].answer]}.`} {attempt.feedback[i].explanation} ({attempt.feedback[i].source})</p>}</fieldset>)}
          <button disabled={!lesson.generated.quiz.every((_, i) => answers[i] !== undefined)} onClick={() => void run(async () => { await save(); setAttempt(await api(`/${course.id}/quiz`, 'POST', { index: course.current, answers })); setCourse(await api('/' + course.id)); })}>Check answers</button>
          {attempt && <p role="status">Score: {attempt.score} / {attempt.total}. Your attempt is saved.</p>}{lesson.attempts.length > 0 && <p>Previous scores: {lesson.attempts.map(a => `${a.score}/${a.total}`).join(' · ')}</p>}
        </>}
        <section className="study-tutor" aria-label="Lesson tutor" aria-busy={asking}>
          <h3>Ask your tutor</h3>
          <p>Ask about this lesson’s excerpts, request a simpler explanation, or work through an example. The last 30 questions and answers are saved with this lesson.</p>
          <div aria-live="polite" aria-relevant="additions">
            {(lesson.discussion || []).map((entry, i) => <article className="study-tutor-exchange" key={`${entry.created_at}-${i}`}>
              <h4>You asked</h4><p className="study-prose">{entry.question}</p>
              <h4>Yomi</h4><p className="study-prose">{entry.answer}</p>
              <div className="study-tutor-sources" aria-label="Answer sources">Sources: {entry.sources.map((label, j) => {
                const source = lesson.sources.find(item => item.label === label);
                return source?.start !== undefined && course.url ? <a key={j} href={`${course.url}&t=${Math.floor(source.start)}s`} target="_blank" rel="noreferrer">{label}</a> : <span key={j}>{label}</span>;
              })}</div>
            </article>)}
          </div>
          <label>Question about this lesson<textarea value={tutorQuestion} maxLength={2000} onChange={e => setTutorQuestion(e.target.value)} placeholder="Can you explain this more simply with an example?" /></label>
          <label className="study-check"><input type="checkbox" checked={tutorCloud} onChange={e => setTutorCloud(e.target.checked)} />Allow configured cloud AI for tutor questions</label>
          <p>{tutorCloud ? 'Your question, lesson excerpts, level, and language may be sent to your configured AI provider.' : 'Tutor questions use local Ollama. Cloud AI is off.'}</p>
          <button disabled={busy || !tutorQuestion.trim()} onClick={() => void askTutor()}>{asking ? 'Tutor is thinking…' : 'Ask tutor'}</button>
          {asking && <p role="status">Reading this lesson’s excerpts…</p>}
        </section>
        <label>Your notes<textarea value={lesson.notes} maxLength={20000} onChange={e => editLesson({ notes: e.target.value })} /></label><label className="study-check"><input type="checkbox" checked={lesson.completed} onChange={e => editLesson({ completed: e.target.checked })} />Mark this lesson complete</label><button onClick={() => void run(async () => { await save(); await refresh(); setMessage('Progress saved on this computer.'); })}>Save progress{dirty ? ' •' : ''}</button>
      </main> : <section className="study-panel"><h2>A small lesson, every day</h2><p>Choose a saved course or import material above. Read the original excerpts, generate an explanation, and practise at your pace.</p></section>}</div>
    </fieldset>
  </section>;
}
