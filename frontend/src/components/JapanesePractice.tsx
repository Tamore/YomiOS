import { useEffect, useState } from 'react';
import { fetchJapaneseCards, type JapaneseCard } from '../api';

type Progress = Record<string, { correct: number; attempts: number }>;
export default function JapanesePractice() {
  const [cards, setCards] = useState<JapaneseCard[]>([]), [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false), [answer, setAnswer] = useState<number | null>(null);
  const [error, setError] = useState(''), [loaded, setLoaded] = useState(false);
  const [progress, setProgress] = useState<Progress>(() => { try { return JSON.parse(localStorage.getItem('yomi.japanese.progress') || '{}'); } catch { return {}; } });
  useEffect(() => { fetchJapaneseCards().then(setCards).catch(() => setError('Could not load cards. Refresh to retry.')).finally(() => setLoaded(true)); }, []);
  const card = cards[index];
  const category = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  if (!card) return <p role="status">{error || (loaded ? 'No cards available.' : 'Loading Japanese cards…')}</p>;
  const wrong = [...new Set(cards.filter(c => c.meaning !== card.meaning).map(c => c.meaning))].slice(0,3);
  const correctIndex = index % (wrong.length + 1);
  const options = [...wrong]; options.splice(correctIndex, 0, card.meaning);
  const scores = Object.values(progress);
  function choose(i: number) {
    if (answer !== null) return;
    setAnswer(i);
    const old = progress[card.id] || { attempts: 0, correct: 0 };
    const next = { ...progress, [card.id]: { attempts: old.attempts + 1, correct: old.correct + Number(i === correctIndex) } };
    setProgress(next);
    try { localStorage.setItem('yomi.japanese.progress', JSON.stringify(next)); } catch { setError('Browser storage is unavailable; this score could not be saved.'); }
  }
  function listen() {
    if (!('speechSynthesis' in window)) { setError('Speech playback is unavailable in this browser.'); return; }
    const voice = speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith('ja'));
    if (!voice) { setError('No Japanese voice is available. Install a Japanese speech voice in Windows language settings, then reopen Yomi.'); return; }
    setError(voice.localService ? '' : 'This Japanese voice uses an online speech service.');
    speechSynthesis.cancel(); const speech = new SpeechSynthesisUtterance(card.kanji); speech.voice=voice; speech.lang='ja-JP'; speech.rate=.9; speechSynthesis.speak(speech);
  }
  function move(delta: number) { setIndex((index + delta + cards.length) % cards.length); setFlipped(false); setAnswer(null); }
  return <section className="japanese-practice study-page"><h1>Japanese practice</h1><p>{category(card.category)} · Card {index+1} of {cards.length}</p>
    <p>Saved score: {scores.reduce((n,p)=>n+p.correct,0)} / {scores.reduce((n,p)=>n+p.attempts,0)} · {scores.length} cards practised</p>
    {error && <p role="status">{error}</p>}
    <div className="study-imports"><section className="study-panel">
      <button className="japanese-card" aria-label={flipped ? 'Show Japanese text' : 'Flip card to show meaning'} aria-pressed={flipped} onClick={()=>setFlipped(!flipped)}>{flipped ? <><strong>{card.meaning}</strong><span>{card.usage_tip}</span></> : <><strong lang="ja">{card.kanji}</strong><span lang="ja">{card.hiragana}</span><span>{card.romaji}</span></>}</button>
      <button onClick={listen}>Listen to pronunciation</button><div className="study-row"><button onClick={()=>move(-1)}>Previous card</button><button onClick={()=>move(1)}>Next card</button></div>
    </section><section className="study-panel"><h2>Meaning practice</h2><p>What does <span lang="ja">{card.kanji}</span> mean?</p>{options.map((option,i)=><button className="study-course" key={option} disabled={answer!==null} onClick={()=>choose(i)}>{option}</button>)}{answer!==null && <p role="status">{answer===correctIndex ? 'Correct!' : `The correct answer is: ${card.meaning}`} Your score is saved.</p>}<p>Move to another card for a new question.</p></section></div>
  </section>;
}
