'use client';

import { useEffect, useRef, useState } from 'react';

const TYPE_LABEL = {
  disclosure: 'Disclosure', survey: 'Survey', plat: 'Plat / map', hoa: 'HOA / covenants', inspection: 'Inspection',
  floor_plan: 'Floor plan', utility: 'Utilities', tax: 'Tax record', permit: 'Permit', hud: 'HUD document', other: 'Document',
};

function money(n) { return n ? '$' + Number(n).toLocaleString('en-US') : ''; }
function size(b) { if (!b) return ''; return b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`; }

export default function Chat({ listing: l, docs = [], embed = false }) {
  const agent = l.agent_name || 'the agent';
  const suggestions = [
    'What are the best features?',
    docs.length ? 'Can I see the disclosures and survey?' : 'How old is the roof and HVAC?',
    'Is there an HOA?',
    l.is_hud ? 'How do I bid on this HUD home?' : 'How do I schedule a showing?',
  ];
  const [messages, setMessages] = useState([
    { role: 'assistant', content: `Hi! Ask me anything about ${l.address}. I'll answer from the listing details${docs.length ? ' and can pull up documents like disclosures and surveys' : ''}, and ${agent} can follow up on anything I don't know.` },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [showLead, setShowLead] = useState(false);
  const [showDocs, setShowDocs] = useState(false);
  const [pendingDoc, setPendingDoc] = useState(null);
  const [unlocked, setUnlocked] = useState(false);
  const [lead, setLead] = useState({ name: '', phone: '', email: '', message: '' });
  const [leadState, setLeadState] = useState('');
  const sessionId = useRef('');
  const endRef = useRef(null);
  const docById = Object.fromEntries(docs.map((d) => [d.id, d]));

  useEffect(() => {
    sessionId.current = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now());
    const gated = docs.find((d) => d.require_contact);
    if (!gated) { setUnlocked(true); return; }
    fetch(`/api/docs/${gated.id}?check=1`).then((r) => r.json()).then((d) => { if (d.ok) setUnlocked(true); }).catch(() => {});
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, busy, showLead, showDocs]);

  async function send(text) {
    const q = (text ?? input).trim();
    if (!q || busy) return;
    const next = [...messages, { role: 'user', content: q }];
    setMessages(next);
    setInput('');
    setBusy(true);
    try {
      const r = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          slug: l.slug,
          sessionId: sessionId.current,
          messages: next.slice(1).map(({ role, content }) => ({ role, content })),
        }),
      });
      const d = await r.json();
      setMessages((m) => [...m, { role: 'assistant', content: d.answer || d.error || 'Sorry, something went wrong.', docIds: d.docIds || [] }]);
      if (d.followup) setShowLead(true);
    } catch {
      setMessages((m) => [...m, { role: 'assistant', content: `I couldn't connect. Please call ${agent}${l.agent_phone ? ' at ' + l.agent_phone : ''}.` }]);
    } finally {
      setBusy(false);
    }
  }

  async function submitLead(e) {
    e.preventDefault();
    setLeadState('sending');
    const lastQ = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const extra = pendingDoc ? `Requested document: ${pendingDoc.title}` : '';
    const r = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...lead, message: [lead.message || lastQ, extra].filter(Boolean).join('\n'), slug: l.slug }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setLeadState(d.error || 'Could not send.'); return; }
    setLeadState('done');
    setShowLead(false);
    setUnlocked(true);
    const first = lead.name.split(' ')[0];
    setMessages((m) => [...m, pendingDoc
      ? { role: 'assistant', content: `Thanks, ${first}! Here's your document. ${agent} will also reach out in case you have questions.`, docIds: [pendingDoc.id] }
      : { role: 'assistant', content: `Thanks, ${first}! ${agent} will reach out shortly.` }]);
    setPendingDoc(null);
  }

  function requestDoc(doc) {
    setPendingDoc(doc);
    setShowLead(true);
  }

  function DocRow({ d }) {
    const meta = [TYPE_LABEL[d.doc_type] || 'Document', size(d.size_bytes)].filter(Boolean).join(' · ');
    const open = unlocked || !d.require_contact;
    return (
      <div className="doc">
        <div className="doc-ico">📄</div>
        <div className="doc-txt"><b>{d.title}</b><span>{meta}</span></div>
        {open
          ? <a className="btn" href={`/api/docs/${d.id}`} target="_blank" rel="noopener">Open</a>
          : <button className="btn" onClick={() => requestDoc(d)}>Get it</button>}
      </div>
    );
  }

  const hero = l.photos?.[0]?.url;

  return (
    <div className={`chat${embed ? ' embed' : ''}`}>
      {!embed && (
        <div className="chat-head">
          <div className="brand">{l.brokerage || 'Lightkeeper Realty'}{l.is_hud ? ' · HUD Home' : ''}</div>
          <h1>{l.address}</h1>
          <div className="meta">
            {[money(l.price), l.beds && `${l.beds} bd`, l.baths && `${l.baths} ba`, l.sqft && `${Number(l.sqft).toLocaleString('en-US')} sq ft`].filter(Boolean).join(' · ')}
          </div>
        </div>
      )}
      {hero && !embed && <img className="hero-img" src={hero} alt="" />}

      <div className="msgs">
        {messages.map((m, i) => (
          <div key={i} className={`turn ${m.role}`}>
            <div className={`msg ${m.role}`}>{m.content}</div>
            {(m.docIds || []).map((id) => docById[id] && <DocRow key={id} d={docById[id]} />)}
          </div>
        ))}
        {busy && <div className="msg assistant typing">Typing…</div>}
        {showDocs && (
          <div className="docs-panel">
            <h3>Property documents</h3>
            {docs.map((d) => <DocRow key={d.id} d={d} />)}
            <p className="fine" style={{ padding: 0 }}>Provided by the seller or third parties as-is. Verify with your own inspection, survey and attorney.</p>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {messages.length < 3 && (
        <div className="chips">
          {suggestions.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}
        </div>
      )}

      {showLead && leadState !== 'done' && (
        <form className="lead" onSubmit={submitLead}>
          <h3>{pendingDoc ? `Where should we send "${pendingDoc.title}"?` : `Want ${agent} to follow up?`}</h3>
          <input required placeholder="Your name" value={lead.name} onChange={(e) => setLead({ ...lead, name: e.target.value })} />
          <input required type="email" placeholder="Email" value={lead.email} onChange={(e) => setLead({ ...lead, email: e.target.value })} />
          <input type="tel" placeholder="Phone (optional)" value={lead.phone} onChange={(e) => setLead({ ...lead, phone: e.target.value })} />
          {!pendingDoc && <textarea placeholder="Anything else? (showing times, questions…)" rows={2} value={lead.message} onChange={(e) => setLead({ ...lead, message: e.target.value })} />}
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" disabled={leadState === 'sending'}>{leadState === 'sending' ? 'Sending…' : pendingDoc ? 'Open document' : 'Send'}</button>
            <button type="button" className="btn secondary" onClick={() => { setShowLead(false); setPendingDoc(null); }}>Not now</button>
          </div>
          {leadState && !['sending', 'done'].includes(leadState) && <p style={{ color: '#b00020' }}>{leadState}</p>}
        </form>
      )}

      {!showLead && (
        <div className="chips">
          {docs.length > 0 && <button onClick={() => setShowDocs((v) => !v)}>📄 Documents ({docs.length})</button>}
          {leadState !== 'done' && <button onClick={() => setShowLead(true)}>📅 Request a showing / talk to {agent}</button>}
        </div>
      )}

      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about this home…" maxLength={500} />
        <button disabled={busy || !input.trim()}>Ask</button>
      </form>
      <div className="fine">
        AI answers come from listing information and may be incomplete. Verify important details with the agent.
        {l.brokerage ? ` Listed by ${l.brokerage}.` : ''} Equal Housing Opportunity.
      </div>
    </div>
  );
}
