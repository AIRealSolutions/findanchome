import { ImageResponse } from 'next/og';
import QRCode from 'qrcode';
import { getListing } from '@/lib/listings';
import { buildSlides } from '@/lib/slides';

export const dynamic = 'force-dynamic';

// Renders one slide of the listing "commercial" as a 1280x720 PNG.
// Used by the Raspberry Pi Zero W player (pi/install-zero-w.sh), which shows images on the
// framebuffer instead of running a browser. Every frame carries the brokerage name (NC advertising rule).

const W = 1280, H = 720;
const C = { navy: '#0b1f33', navy2: '#12304d', gold: '#e8b44c', sea: '#3f8f9a', white: '#ffffff' };

const money = (n) => (n ? '$' + Number(n).toLocaleString('en-US') : '');
const cityLine = (l) => [l.city, l.state].filter(Boolean).join(', ') + (l.zip ? ' ' + l.zip : '');

function Bg({ photo, shade = 'bottom' }) {
  const grad = shade === 'side'
    ? 'linear-gradient(90deg, rgba(8,24,40,0.96) 0%, rgba(8,24,40,0.88) 50%, rgba(8,24,40,0.35) 100%)'
    : 'linear-gradient(0deg, rgba(5,15,28,0.92) 0%, rgba(5,15,28,0.35) 45%, rgba(5,15,28,0) 70%)';
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, display: 'flex',
      backgroundImage: `linear-gradient(135deg, ${C.navy2}, ${C.sea})` }}>
      {photo?.url ? <img src={photo.url} width={W} height={H} style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, objectFit: 'cover' }} /> : null}
      <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, backgroundImage: grad }} />
    </div>
  );
}

function Chip({ children, color = C.gold, text = C.navy }) {
  return (
    <div style={{ display: 'flex', background: color, color: text, fontSize: 18, fontWeight: 800, letterSpacing: 2,
      textTransform: 'uppercase', padding: '6px 14px', borderRadius: 6, marginRight: 10 }}>{children}</div>
  );
}

function Bar({ l }) {
  return (
    <div style={{ position: 'absolute', left: 0, bottom: 0, width: W, height: 58, background: 'rgba(6,18,32,0.92)',
      display: 'flex', alignItems: 'center', padding: '0 36px', fontSize: 20, color: C.white }}>
      <div style={{ display: 'flex', color: C.gold, fontWeight: 800 }}>{l.brokerage || 'Lightkeeper Realty'}</div>
      <div style={{ display: 'flex', opacity: 0.4, margin: '0 16px' }}>|</div>
      <div style={{ display: 'flex' }}>{[l.agent_name, l.agent_phone].filter(Boolean).join(' · ')}</div>
      <div style={{ display: 'flex', flex: 1 }} />
      <div style={{ display: 'flex' }}>{l.address + (l.city ? ', ' + l.city : '')}</div>
    </div>
  );
}

function SmallQr({ qr }) {
  return (
    <div style={{ position: 'absolute', left: W - 36 - 150, top: H - 78 - 186, width: 150, height: 186, background: C.white, borderRadius: 12, padding: 10,
      display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <img src={qr} width={130} height={130} />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', color: C.navy, fontWeight: 800, fontSize: 15, marginTop: 6 }}>
        <span>Questions?</span><span>Scan to ask</span>
      </div>
    </div>
  );
}

function Tick({ children, color = C.gold, text = C.navy }) {
  return (
    <div style={{ display: 'flex', width: 30, height: 30, borderRadius: 15, background: color, color: text, fontWeight: 900,
      fontSize: 18, alignItems: 'center', justifyContent: 'center', marginRight: 14, flexShrink: 0 }}>{children}</div>
  );
}

function Slide({ s, l, qr, qrBig }) {
  if (s.type === 'hero') {
    return (
      <>
        <Bg photo={s.photo} />
        <div style={{ position: 'absolute', left: 76, width: W - 76 - 230, bottom: 110, display: 'flex', flexDirection: 'column', color: C.white }}>
          <div style={{ display: 'flex', marginBottom: 16 }}>
            <Chip>Now Showing</Chip>
            {l.is_hud ? <Chip color={C.sea} text={C.white}>HUD Home</Chip> : null}
          </div>
          <div style={{ display: 'flex', fontSize: 52, fontWeight: 800, lineHeight: 1.05 }}>{l.headline || l.address}</div>
          <div style={{ display: 'flex', fontSize: 24, opacity: 0.92, marginTop: 10 }}>{`${l.address} · ${cityLine(l)}`}</div>
          <div style={{ display: 'flex', alignItems: 'flex-end', marginTop: 20 }}>
            {l.price ? <div style={{ display: 'flex', fontSize: 46, fontWeight: 800, color: C.gold, marginRight: 30 }}>{money(l.price)}</div> : null}
            {l.beds ? <div style={{ display: 'flex', fontSize: 26, marginRight: 26, marginBottom: 6 }}>{`${l.beds} beds`}</div> : null}
            {l.baths ? <div style={{ display: 'flex', fontSize: 26, marginRight: 26, marginBottom: 6 }}>{`${l.baths} baths`}</div> : null}
            {l.sqft ? <div style={{ display: 'flex', fontSize: 26, marginBottom: 6 }}>{`${Number(l.sqft).toLocaleString('en-US')} sq ft`}</div> : null}
          </div>
        </div>
        <SmallQr qr={qr} />
      </>
    );
  }

  if (s.type === 'photo') {
    return (
      <>
        <Bg photo={s.photo} />
        {s.photo?.caption ? (
          <div style={{ position: 'absolute', left: 76, width: W - 76 - 230, bottom: 110, display: 'flex', color: C.white, fontSize: 38, fontWeight: 700 }}>
            {s.photo.caption}
          </div>
        ) : null}
        <SmallQr qr={qr} />
      </>
    );
  }

  if (s.type === 'list' || s.type === 'hud') {
    const hud = s.type === 'hud';
    const two = s.columns === 2;
    return (
      <>
        <Bg photo={s.photo} shade="side" />
        <div style={{ position: 'absolute', left: 76, top: 80, width: 760, display: 'flex', flexDirection: 'column', color: C.white }}>
          <div style={{ display: 'flex', marginBottom: 16 }}>
            {hud ? <Chip color={C.sea} text={C.white}>HUD Home</Chip> : <Chip>{l.headline ? 'Featured' : 'Listing'}</Chip>}
          </div>
          <div style={{ display: 'flex', fontSize: 42, fontWeight: 800, marginBottom: 26 }}>{hud ? 'How to Buy This HUD Home' : s.title}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap' }}>
            {s.items.map((t, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'flex-start', width: two ? 370 : 740, marginBottom: 18, fontSize: 23 }}>
                {hud ? <Tick color={C.sea} text={C.white}>{String(i + 1)}</Tick> : <Tick><svg width="18" height="18" viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5" stroke="#0b1f33" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg></Tick>}
                <div style={{ display: 'flex', flex: 1, paddingRight: 12 }}>{t}</div>
              </div>
            ))}
          </div>
          {hud && l.hud_case_number ? <div style={{ display: 'flex', fontSize: 19, opacity: 0.8, marginTop: 10 }}>{`HUD case #${l.hud_case_number}`}</div> : null}
        </div>
        <SmallQr qr={qr} />
      </>
    );
  }

  // contact
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H - 58, display: 'flex', alignItems: 'center', justifyContent: 'center',
      backgroundImage: `radial-gradient(circle at 30% 30%, ${C.navy2}, ${C.navy})`, color: C.white }}>
      <div style={{ display: 'flex', background: C.white, padding: 16, borderRadius: 16, marginRight: 80 }}>
        <img src={qrBig} width={300} height={300} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 620 }}>
        <div style={{ display: 'flex', fontSize: 44, fontWeight: 800, lineHeight: 1.1, marginBottom: 16 }}>Have a question about this home?</div>
        <div style={{ display: 'flex', fontSize: 24, marginTop: 8 }}>Scan with your phone camera — get answers instantly.</div>
        <div style={{ display: 'flex', fontSize: 24, marginTop: 8 }}>Want a showing or to make an offer? Leave your info and we'll call you.</div>
        <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, color: C.gold, marginTop: 30 }}>
          {(l.agent_name || '') + (l.agent_phone ? ' · ' + l.agent_phone : '')}
        </div>
        <div style={{ display: 'flex', fontSize: 24, marginTop: 8 }}>{l.brokerage || ''}</div>
      </div>
    </div>
  );
}

export async function GET(req, { params }) {
  const { slug, n } = await params;
  const listing = await getListing(slug);
  if (!listing) return new Response('Not found', { status: 404 });

  const slides = buildSlides(listing);
  const i = Number.parseInt(n, 10);
  if (!Number.isInteger(i) || i < 0 || i >= slides.length) return new Response('Not found', { status: 404 });
  const s = slides[i];

  const base = process.env.PUBLIC_BASE_URL || new URL(req.url).origin;
  const askUrl = `${base}/ask/${encodeURIComponent(slug)}`;
  const qrOpts = { errorCorrectionLevel: 'M', margin: 1, color: { dark: '#0b1f33', light: '#ffffff' } };
  const [qr, qrBig] = await Promise.all([
    QRCode.toDataURL(askUrl, { ...qrOpts, width: 260 }),
    s.type === 'contact' ? QRCode.toDataURL(askUrl, { ...qrOpts, width: 600 }) : null,
  ]);

  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: 'flex', position: 'relative', background: C.navy, fontFamily: 'sans-serif' }}>
        <Slide s={s} l={listing} qr={qr} qrBig={qrBig} />
        <Bar l={listing} />
      </div>
    ),
    {
      width: W,
      height: H,
      // ?v=<updated_at> in the URL busts the cache when the listing changes.
      headers: { 'Cache-Control': 'public, max-age=300, s-maxage=3600' },
    },
  );
}
