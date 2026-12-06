import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { BROKERAGE, absoluteUrl } from '@/lib/site';
import { deliverEmail, emailConfigured } from '@/lib/email';

// A broker sends a client a home value update: the newest value on one of their tracked homes
// (fanc_home_values), the change since purchase and a link to My Home. Runs with the broker's own session, so
// the database's access rules apply. Marks the value as sent (which also shows it on the client's My Home page)
// and logs the email on the client's timeline. Without email set up, the text comes back for the broker to send.

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const longDate = (d: string) => {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

export async function POST(request: Request) {
  const auth = request.headers.get('authorization');
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : '';
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !key) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const supabase = createClient(url, key, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: u } = await supabase.auth.getUser(token);
  if (!u.user) return NextResponse.json({ error: 'Your session has expired.' }, { status: 401 });
  const { data: me } = await supabase.from('fanc_user_profiles').select('role, first_name, last_name').eq('id', u.user.id).maybeSingle();
  if (!me || !['broker', 'admin'].includes(me.role)) return NextResponse.json({ error: 'Only brokers can send value updates.' }, { status: 403 });

  const body = await request.json().catch(() => null);
  const valueId = typeof body?.valueId === 'string' ? body.valueId : '';
  const preview = body?.preview === true;
  if (!valueId) return NextResponse.json({ error: 'Pick a value to send.' }, { status: 400 });

  const { data: v } = await supabase.from('fanc_home_values').select('id, home_id, as_of, value, low, high, notes').eq('id', valueId).maybeSingle();
  if (!v) return NextResponse.json({ error: 'Value not found.' }, { status: 404 });
  const { data: h } = await supabase.from('fanc_client_homes')
    .select('id, client_id, address, city, purchase_price, purchase_date').eq('id', v.home_id).maybeSingle();
  if (!h) return NextResponse.json({ error: 'Home not found.' }, { status: 404 });
  const { data: c } = await supabase.from('fanc_clients')
    .select('id, first_name, spouse_name, email, do_not_contact, portal_access').eq('id', h.client_id).maybeSingle();
  if (!c) return NextResponse.json({ error: 'Client not found.' }, { status: 404 });

  const broker = [me.first_name, me.last_name].filter(Boolean).join(' ') || BROKERAGE.agent;
  const names = [c.first_name, c.spouse_name].filter(Boolean).join(' and ');
  const value = Number(v.value);
  const range = v.low && v.high ? ` (a likely range of ${money(Number(v.low))} to ${money(Number(v.high))})` : '';
  const bought = h.purchase_price ? Number(h.purchase_price) : null;
  const change = bought ? value - bought : null;
  const changeLine = bought && change != null
    ? `That is ${change >= 0 ? 'up' : 'down'} ${money(Math.abs(change))} (${((Math.abs(change) / bought) * 100).toFixed(0)}%) from the ${money(bought)} you paid${h.purchase_date ? ` in ${longDate(h.purchase_date).replace(/ \d+,/, '')}` : ''}.`
    : '';
  const portal = c.portal_access ? `\n\nYour home page, with this update, your key dates and your service providers: ${absoluteUrl('/dashboard/my-home')}` : '';
  const subject = `Your home value update: ${h.address}`;
  const text = [
    `Hi ${names},`,
    '',
    `Here is your updated value estimate for ${h.address}${h.city ? `, ${h.city}` : ''} as of ${longDate(v.as_of)}: about ${money(value)}${range}.`,
    changeLine,
    v.notes ? `\n${v.notes}` : '',
    '',
    `This is my opinion of value based on recent sales nearby, not an appraisal. If you're thinking about refinancing, adding on, or selling one day, I'm glad to walk through the numbers with you.${portal}`,
    '',
    broker,
    `${BROKERAGE.name} · ${BROKERAGE.phone}`,
  ].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');

  if (preview) return NextResponse.json({ subject, text, to: c.email });

  const email = (c.email ?? '').trim().toLowerCase();
  const markSent = async (how: string) => {
    const now = new Date().toISOString();
    await supabase.from('fanc_home_values').update({ sent_at: now }).eq('id', v.id);
    await supabase.from('fanc_client_homes').update({ last_value_sent_at: now }).eq('id', h.id);
    await supabase.from('fanc_client_activity').insert({
      client_id: c.id, kind: 'email', author_id: u.user.id, author_name: broker,
      body: `Home value update ${how}: ${h.address} about ${money(value)} as of ${longDate(v.as_of)}.`,
    });
  };

  if (c.do_not_contact) return NextResponse.json({ sent: false, subject, text, message: 'Not sent: this client is marked do not contact.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ sent: false, subject, text, message: 'Add an email address to this client first, or copy the text below.' });
  if (!emailConfigured()) {
    await markSent('prepared (send it yourself)');
    return NextResponse.json({ sent: false, subject, text, message: 'Email isn’t set up, so copy the text below and send it yourself. It is marked as sent.' });
  }
  const r = await deliverEmail([email], subject, text, u.user.email ?? undefined);
  if (!r.ok) return NextResponse.json({ sent: false, subject, text, message: `The email failed: ${r.error}` });
  await markSent('emailed');
  return NextResponse.json({ sent: true });
}
