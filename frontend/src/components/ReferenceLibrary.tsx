import { FileText, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { referenceRequest } from '../api';
type Doc = { id: string; name: string; selected: boolean; size: number; characters: number; folder: string | null; url: string | null };
export default function ReferenceLibrary() {
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [folders, setFolders] = useState<string[]>([]);
  const [folder, setFolder] = useState('');
  const [newName, setNewName] = useState('');
  const [url, setUrl] = useState('');
  const [linkMode, setLinkMode] = useState('download');
  const reload = async () => {
    const [documents, names] = await Promise.all([referenceRequest(), referenceRequest('/folders')]);
    setDocs(documents); setFolders(names);
  };
  const json = (method: string, body: object) => ({method, headers: {'Content-Type':'application/json'}, body: JSON.stringify(body)});
  async function change(action: () => Promise<void>) {
    setBusy(true); setMessage('');
    try { await action(); await reload(); } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  }
  useEffect(() => { reload().catch(() => setMessage('Unable to load documents.')); }, []);
  async function upload(files: FileList | null) {
    if (!files?.length || busy) return;
    const batch = Array.from(files);
    setBusy(true);
    setMessage('');
    try {
      for (const file of batch) {
        if (file.size > 20 * 1024 * 1024) throw new Error('Maximum file size is 20 MB.');
        const saved = await referenceRequest('', { method: 'POST', headers: { 'X-File-Name': encodeURIComponent(file.name) }, body: file });
        if (folder) await referenceRequest('/' + saved.id + '/folder', json('PUT', {name: folder}));
      }
      await reload();
      setMessage('Uploaded. Select a document to use it in chat and voice answers.');
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  }
  async function select(doc: Doc) {
    setBusy(true);
    try {
      await referenceRequest('/' + doc.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ selected: !doc.selected }) });
      await reload();
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  }
  return <section className="library" aria-labelledby="library-title">
    <header className="library-heading">
      <h1 id="library-title">Reference library</h1>
      <p>Choose the documents Yomi can reference in chat and voice.</p>
    </header>
    <div className="library-list library-tools">
      <label>Folder <select value={folder} disabled={busy} onChange={e => setFolder(e.target.value)}>
        <option value="">All documents</option>{folders.map(f => <option key={f}>{f}</option>)}
      </select></label>
      {folder && <><button disabled={busy} onClick={()=>{const name=window.prompt('New folder name',folder);if(name?.trim())void change(async()=>{await referenceRequest('/folders/manage?old='+encodeURIComponent(folder),json('PUT',{name}));setFolder(name.trim());});}}>Rename folder</button><button disabled={busy} onClick={()=>{if(window.confirm('Remove this folder? Its documents will remain in Unfiled.'))void change(async()=>{await referenceRequest('/folders/manage?name='+encodeURIComponent(folder),{method:'DELETE'});setFolder('');});}}>Remove folder</button></>}
      <form onSubmit={e => { e.preventDefault(); void change(async () => {
        const name = newName.trim(); await referenceRequest('/folders', json('POST', {name}));
        setFolder(name); setNewName('');
      }); }}>
        <input aria-label="New folder name" placeholder="New folder name" maxLength={100} value={newName} onChange={e=>setNewName(e.target.value)}/>
        <button className="bklit-btn bklit-btn-outline" disabled={busy || !newName.trim()}>Create folder</button>
      </form>
      <form onSubmit={e => { e.preventDefault(); void change(async () => {
        const destination = folder || 'Study materials';
        const result = await referenceRequest(linkMode === 'download' ? '/download' : '/web', json('POST', {url: url.trim(), folder: destination}));
        setFolder(destination); setMessage(result.reply || 'Page saved.');
        if (result.tool_used !== 'file_discovery') setUrl('');
      }); }}>
        <select aria-label="Link import type" value={linkMode} disabled={busy} onChange={e=>setLinkMode(e.target.value)}><option value="download">Download file</option><option value="page">Save page text</option></select>
        <input type="url" aria-label="Public file or web page URL" placeholder="https://…" value={url} onChange={e=>setUrl(e.target.value)} required/>
        <button className="bklit-btn bklit-btn-default" disabled={busy || !url.trim()}>{busy ? 'Importing…' : linkMode === 'download' ? 'Download file' : 'Save page text'}</button>
      </form>
    </div>
    <div className="library-drop" data-dragging={dragging}
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={event => { event.preventDefault(); setDragging(false); void upload(event.dataTransfer.files); }}>
      <Upload size={22} aria-hidden="true" />
      <div><h2>Drop documents here</h2><p>PDF, DOCX, TXT or Markdown · 20 MB per file · 300 pages per PDF</p></div>
      <button type="button" className="bklit-btn bklit-btn-default" disabled={busy} onClick={() => picker.current?.click()}>Choose files</button>
      <input ref={picker} hidden type="file" multiple accept=".pdf,.docx,.txt,.md"
        onChange={event => { void upload(event.target.files); event.target.value = ''; }} />
    </div>
    <div className="library-list"><h2>Your documents</h2>
      <p>Selected excerpts may be sent to your configured AI provider.</p>
      {message && <p role="status" style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{message}</p>}
      {docs.filter(doc => !folder || doc.folder === folder).map(doc => <div key={doc.id} className="library-item">
        <FileText size={20} aria-hidden="true" />
        <span>{doc.url ? <a href={doc.url} target="_blank" rel="noreferrer">{doc.name}</a> : doc.name}<small>{Math.ceil(doc.size / 1024)} KB · {doc.characters ? `${doc.characters.toLocaleString()} characters` : 'Stored only · no searchable text'}</small>
          {/^[a-f0-9]{64}$/.test(doc.id) && <a href={`http://127.0.0.1:8765/api/references/${doc.id}/file`}>Download saved file</a>}
        </span>
        <select aria-label={'Folder for ' + doc.name} disabled={busy} value={doc.folder || ''} onChange={e=>{
          const name=e.target.value; void change(async()=>{await referenceRequest('/'+doc.id+'/folder',json('PUT',{name}));});
        }}><option value="">Unfiled</option>{folders.map(f=><option key={f}>{f}</option>)}</select>
        <label className="reference-toggle">Use in chat <input aria-label={'Use ' + doc.name + ' in chat'} type="checkbox" checked={Boolean(doc.selected)} disabled={busy || !doc.characters} onChange={() => void select(doc)} /></label>
        <div className="library-item-actions"><button disabled={busy} onClick={()=>{const name=window.prompt('Document name',doc.name);if(name?.trim())void change(async()=>{await referenceRequest('/'+doc.id+'/name',json('PUT',{name}));});}}>Rename</button><button disabled={busy} onClick={()=>{if(window.confirm('Remove '+doc.name+' from the library and chat references?'))void change(async()=>{await referenceRequest('/'+doc.id,{method:'DELETE'});});}}>Remove</button></div>
      </div>)}
      {!docs.some(doc => !folder || doc.folder === folder) && <p>{folder ? 'No documents in this folder.' : 'No documents added yet.'}</p>}
    </div>
  </section>;
}
