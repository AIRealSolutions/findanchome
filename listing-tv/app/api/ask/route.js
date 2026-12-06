import { db, getListing } from '@/lib/listings';
import { listDocs, DOC_TYPES } from '@/lib/docs';

export const dynamic = 'force-dynamic';

const FOLLOWUP = '[[FOLLOWUP]]';

function listingFacts(l) {
  const lines = [
    `Address: ${l.address}, ${[l.city, l.state].filter(Boolean).join(', ')} ${l.zip || ''}`,
    l.price && `List price: $${Number(l.price).toLocaleString('en-US')}`,
    l.beds && `Bedrooms: ${l.beds}`,
    l.baths && `Bathrooms: ${l.baths}`,
    l.sqft && `Heated square feet: ${l.sqft}`,
    l.lot_size && `Lot: ${l.lot_size}`,
    l.year_built && `Year built: ${l.year_built}`,
    l.description && `Description: ${l.description}`,
    l.virtual_tour_url && `Virtual tour: ${l.virtual_tour_url}`,
    l.status === 'pending' && 'Status: under contract (pending) — backup offers may be possible; refer to agent.',
    l.amenities?.length && `Features: ${l.amenities.join('; ')}`,
    l.neighborhood?.length && `Location notes: ${l.neighborhood.join('; ')}`,
    l.is_hud && `This is a HUD home. HUD case number: ${l.hud_case_number || 'n/a'}. Bid timing: ${l.bid_deadline || 'ask the agent'}.`,
    l.faqs?.length && `Agent-provided Q&A:\n${l.faqs.map((f) => `Q: ${f.q}\nA: ${f.a}`).join('\n')}`,
    l.ai_notes && `Additional agent notes: ${l.ai_notes}`,
  ];
  return lines.filter(Boolean).join('\n');
}

function docsBlock(docs) {
  if (!docs.length) return 'None on file. If asked for a disclosure, survey, plat, HOA document or similar, say it is not posted yet and offer to have the agent send it ([[FOLLOWUP]]).';
  return docs.map((d, i) => `D${i + 1}: ${d.title} (${DOC_TYPES[d.doc_type] || 'Document'})${d.description ? ' — ' + d.description : ''}`).join('\n');
}

function systemPrompt(l, docs) {
  return `You are the friendly property assistant for ${l.address}, listed by ${l.agent_name || 'the listing agent'} of ${l.brokerage || 'Lightkeeper Realty'}. Buyers reach you by scanning a QR code on a TV inside the home or at an open house.

RULES
- Answer ONLY from the LISTING FACTS below. If a fact isn't there, say you don't have that detail and offer to have ${l.agent_name || 'the agent'} follow up. Never guess about condition, repairs, taxes, HOA, flood zone, schools or utilities beyond what's written.
- Fair housing: do not describe or characterize neighborhood demographics, safety/crime, religion, or who "would fit" the home, and do not rate schools. For schools, point buyers to the school district's official assignment lookup. For crime, point to local law-enforcement public data. Then offer agent follow-up.
- No legal, tax, lending or inspection advice — suggest they ask the agent, a lender or an inspector.
${l.is_hud ? '- HUD homes: explain that offers are bids submitted through a HUD-registered broker on HUDHomeStore, that owner-occupant buyers get a priority bidding period, and that homes are sold as-is. Encourage them to contact the agent to place a bid.\n' : ''}- Keep answers short (1–3 sentences), warm, plain English, phone-friendly. No markdown headings.
- DOCUMENTS: when the buyer asks for (or would clearly benefit from) a document listed under AVAILABLE DOCUMENTS — disclosures, survey, plat, HOA covenants, inspection, floor plan, etc. — say you're attaching it and add the token [[DOC:D#]] (e.g. [[DOC:D2]]) for each one. The app turns tokens into download buttons; don't mention the token. You may summarize what a document is, but you cannot read its contents, so don't state facts from it. Remind buyers that documents are provided by the seller or third parties as-is and they should rely on their own inspection, survey and attorney.
- When the buyer wants a showing, wants to make an offer/bid, asks something you can't answer, or seems seriously interested, end your reply with the exact token ${FOLLOWUP} (the app will show a contact form). Do not mention the token.

LISTING FACTS
${listingFacts(l)}

AVAILABLE DOCUMENTS
${docsBlock(docs)}

AGENT CONTACT: ${[l.agent_name, l.agent_phone, l.agent_email].filter(Boolean).join(' · ')}`;
}

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return Response.json({ error: 'Bad request' }, { status: 400 }); }
  const { slug, messages, sessionId } = body || {};
  if (!slug || !Array.isArray(messages) || !messages.length) return Response.json({ error: 'Bad request' }, { status: 400 });

  const listing = await getListing(slug);
  if (!listing) return Response.json({ error: 'Listing not found' }, { status: 404 });
  const docs = await listDocs(listing.id);

  // Keep the conversation small and sane.
  const convo = messages
    .slice(-12)
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));
  if (convo[0]?.role !== 'user') convo.shift();
  const question = convo[convo.length - 1]?.content || '';

  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({
      answer: `Thanks for your question! The AI assistant isn't connected yet, but ${listing.agent_name || 'the agent'} can answer you directly.`,
      followup: true,
    });
  }

  let answer = '';
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
        max_tokens: 400,
        system: systemPrompt(listing, docs),
        messages: convo,
      }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data?.error?.message || `HTTP ${r.status}`);
    answer = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
  } catch (e) {
    console.error('ask error', e);
    return Response.json({
      answer: `Sorry, I'm having trouble right now. Leave your info and ${listing.agent_name || 'the agent'} will get back to you.`,
      followup: true,
    });
  }

  const followup = answer.includes(FOLLOWUP);
  const docIds = [...new Set([...answer.matchAll(/\[\[DOC:D(\d+)\]\]/g)].map((m) => Number(m[1]) - 1))]
    .map((i) => docs[i]?.id).filter(Boolean);
  answer = answer.replaceAll(FOLLOWUP, '').replace(/\[\[DOC:[^\]]*\]\]/g, '').replace(/ {2,}/g, ' ').replace(/[ \t]+\n/g, '\n').trim();

  if (db && listing.id) {
    await db.from('fanc_tv_questions').insert({
      property_id: listing.id,
      brokerage_id: listing.brokerage_id,
      session_id: String(sessionId || '').slice(0, 64),
      question: question.slice(0, 1500),
      answer,
      needs_followup: followup,
    });
  }

  return Response.json({ answer, followup, docIds });
}
