'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import {
  AlertTriangle, ArrowLeft, CalendarPlus, Check, ClipboardCheck, Copy, Download, Loader2, Printer, RefreshCw, Sparkles,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { createClient } from '@/lib/supabase/client';
import { photoUrls } from '@/lib/field';
import { opportunityTitle, type ListingOpportunity, type ListingPhoto } from '@/lib/listings';
import {
  AUDIENCES, LISTING_STATUSES, PRIVATE_SHOTS, areaBackground, shotKeyOf, specsLine, statusMeta, templateCopy,
  type MarketingCopy, type MarketingKit, type MarketingSettings, type VisitData,
} from '@/lib/listing-visit';
import { BROKERAGE, SITE_URL } from '@/lib/site';

type Tab = 'flyer' | 'postcard' | 'square' | 'story' | 'copy';
const TABS: { value: Tab; label: string }[] = [
  { value: 'flyer', label: 'Flyer' },
  { value: 'postcard', label: 'Postcard' },
  { value: 'square', label: 'Social post' },
  { value: 'story', label: 'Story / reel cover' },
  { value: 'copy', label: 'All copy' },
];

const NAVY = '#0f2a4a';
const GOLD = '#c9a227';
const input = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent';

const money = (p: string) => {
  const t = p.trim();
  if (!t) return '';
  const n = Number(t.replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? `$${n.toLocaleString()}` : t;
};

interface Agent { name: string; phone: string; email: string; photo: string | null }

// ───────────────────────── Canvas graphics ─────────────────────────

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Draw an image to fill the box, cropping the overflow (CSS object-fit: cover). */
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height);
  const sw = w / s;
  const sh = h / s;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines) break;
    } else line = test;
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && words.join(' ') !== lines.join(' ')) lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '…');
  return lines;
}

function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, bg: string, fg: string) {
  ctx.font = `800 ${size}px ui-sans-serif, system-ui, sans-serif`;
  const w = ctx.measureText(text).width + size * 1.4;
  const h = size * 1.9;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + size * 0.7, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
}

interface GraphicData {
  banner: string; headline: string; specs: string; price: string; address: string; highlights: string[]; openHouse: string;
  photos: string[]; agent: Agent;
}

async function drawGraphic(canvas: HTMLCanvasElement, kind: 'square' | 'story', d: GraphicData) {
  const W = 1080;
  const H = kind === 'square' ? 1080 : 1920;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const [imgs, logo] = await Promise.all([Promise.all(d.photos.slice(0, 3).map(loadImage)), loadImage('/lightkeeper-logo.jpg')]);
  const [hero, a, b] = imgs;
  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 0, W, H);
  const sans = 'ui-sans-serif, system-ui, sans-serif';
  const serif = 'Georgia, "Times New Roman", serif';

  if (kind === 'square') {
    if (hero) cover(ctx, hero, 0, 0, W, H);
    const g = ctx.createLinearGradient(0, H * 0.38, 0, H);
    g.addColorStop(0, 'rgba(10,25,45,0)');
    g.addColorStop(0.55, 'rgba(10,25,45,0.78)');
    g.addColorStop(1, 'rgba(10,25,45,0.95)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    pill(ctx, d.banner, 56, 56, 34, GOLD, '#111');
    if (logo) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.roundRect(W - 196, 44, 152, 152, 20);
      ctx.fill();
      ctx.drawImage(logo, W - 188, 52, 136, 136);
    }
    ctx.fillStyle = '#fff';
    ctx.font = `700 70px ${serif}`;
    const lines = wrap(ctx, d.headline, W - 112, 2);
    let y = H - 330 - (lines.length - 1) * 78;
    lines.forEach((l) => {
      ctx.fillText(l, 56, y);
      y += 78;
    });
    ctx.font = `500 34px ${sans}`;
    ctx.fillStyle = '#dbe7f5';
    ctx.fillText(wrap(ctx, d.address, W - 112, 1)[0] ?? '', 56, y + 6);
    ctx.font = `600 36px ${sans}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(d.specs, 56, y + 62);
    if (d.price) {
      ctx.font = `800 58px ${sans}`;
      ctx.fillStyle = GOLD;
      ctx.fillText(d.price, 56, y + 140);
    }
    ctx.font = `500 28px ${sans}`;
    ctx.fillStyle = '#dbe7f5';
    const foot = d.openHouse ? `Open house ${d.openHouse}` : `${d.agent.name} · ${d.agent.phone}`;
    ctx.textAlign = 'right';
    ctx.fillText(wrap(ctx, foot, 560, 1)[0] ?? '', W - 56, H - 56);
    ctx.textAlign = 'left';
    ctx.fillText(BROKERAGE.name, 56, H - 56);
  } else {
    const heroH = 1060;
    if (hero) cover(ctx, hero, 0, 0, W, heroH);
    pill(ctx, d.banner, 60, 120, 40, GOLD, '#111');
    let y = heroH;
    if (a || b) {
      const gap = 8;
      const w = (W - gap) / 2;
      if (a) cover(ctx, a, 0, y + gap, b ? w : W, 360);
      if (b) cover(ctx, b, w + gap, y + gap, w, 360);
      y += 360 + gap;
    }
    ctx.fillStyle = '#fff';
    ctx.font = `700 64px ${serif}`;
    const lines = wrap(ctx, d.headline, W - 120, 2);
    y += 90;
    lines.forEach((l) => {
      ctx.fillText(l, 60, y);
      y += 74;
    });
    ctx.font = `600 36px ${sans}`;
    ctx.fillStyle = '#dbe7f5';
    ctx.fillText(d.specs, 60, y + 4);
    if (d.price) {
      ctx.font = `800 56px ${sans}`;
      ctx.fillStyle = GOLD;
      ctx.fillText(d.price, 60, y + 80);
    }
    ctx.font = `500 30px ${sans}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(wrap(ctx, d.openHouse ? `Open house ${d.openHouse}` : d.address, W - 120, 1)[0] ?? '', 60, y + 140);
    // Footer band
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, H - 150, W, 150);
    if (logo) ctx.drawImage(logo, 40, H - 135, 120, 120);
    ctx.fillStyle = NAVY;
    ctx.font = `700 36px ${sans}`;
    ctx.fillText(d.agent.name, 186, H - 86);
    ctx.font = `500 30px ${sans}`;
    ctx.fillText(`${d.agent.phone} · ${BROKERAGE.name}`, 186, H - 40);
  }
}

function CanvasGraphic({ kind, data, filename }: { kind: 'square' | 'story'; data: GraphicData; filename: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(data);
  useEffect(() => {
    if (ref.current) drawGraphic(ref.current, kind, JSON.parse(key));
  }, [kind, key]);
  const download = () => {
    setError('');
    try {
      ref.current!.toBlob((blob) => {
        if (!blob) return setError('Couldn’t create the image.');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }, 'image/png');
    } catch {
      setError('The browser blocked the download because of a photo’s security settings. Long-press the image to save it instead.');
    }
  };
  return (
    <div>
      <canvas ref={ref} className={`w-full ${kind === 'square' ? 'max-w-[540px]' : 'max-w-[360px]'} h-auto rounded-xl shadow-lg border border-gray-200`} />
      <button type="button" onClick={download} className="mt-3 inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700">
        <Download size={16} /> Download PNG ({kind === 'square' ? '1080×1080' : '1080×1920'})
      </button>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}

// ───────────────────────── Print pieces ─────────────────────────

/** Shows a fixed-size print piece scaled to fit the screen; prints at full size. */
export function Scaled({ width, height, children }: { width: number; height: number; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  return (
    <div ref={box} className="w-full">
      <div style={{ height: height * scale }} className="print-reset-height">
        <div style={{ width, height, transform: `scale(${scale})`, transformOrigin: 'top left' }} className="print-reset shadow-xl ring-1 ring-gray-200 bg-white">
          {children}
        </div>
      </div>
    </div>
  );
}

function Photo({ src, className, style }: { src?: string; className?: string; style?: React.CSSProperties }) {
  // eslint-disable-next-line @next/next/no-img-element -- signed URL inside a print layout
  return src ? <img src={src} alt="" className={`object-cover ${className ?? ''}`} style={style} /> : <div className={`bg-slate-200 ${className ?? ''}`} style={style} />;
}

function AgentBlock({ agent, qr, dark }: { agent: Agent; qr: string; dark?: boolean }) {
  return (
    <div className="flex items-center gap-4">
      {agent.photo && <Photo src={agent.photo} className="w-[72px] h-[72px] rounded-full object-top" />}
      <div className="flex-1 min-w-0">
        <p className={`text-[18px] font-bold ${dark ? 'text-white' : 'text-slate-900'}`}>{agent.name}</p>
        <p className={`text-[14px] ${dark ? 'text-blue-100' : 'text-slate-600'}`}>{agent.phone}{agent.email ? ` · ${agent.email}` : ''}</p>
        <p className={`text-[13px] ${dark ? 'text-blue-200' : 'text-slate-500'}`}>{BROKERAGE.name} · findanchome.com</p>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- local logo */}
      <img src="/lightkeeper-logo.jpg" alt="Lightkeeper Realty" className="w-[72px] h-[72px] rounded bg-white p-1" />
      {qr && (
        // eslint-disable-next-line @next/next/no-img-element -- generated QR
        <img src={qr} alt="QR code" className="w-[84px] h-[84px] bg-white p-1 rounded" />
      )}
    </div>
  );
}

function Flyer({ copy, s, photos, address, specs, agent, qr }: {
  copy: MarketingCopy; s: MarketingSettings; photos: string[]; address: string; specs: string; agent: Agent; qr: string;
}) {
  const price = money(s.price);
  return (
    <div className="w-[816px] h-[1056px] overflow-hidden flex flex-col bg-white text-slate-900" style={{ fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}>
      <div className="flex items-center justify-between px-10 h-[72px]" style={{ background: NAVY }}>
        <span className="text-[26px] font-extrabold tracking-[0.25em]" style={{ color: GOLD }}>{statusMeta(s.status).banner}</span>
        {price && <span className="text-[28px] font-bold text-white">{price}</span>}
      </div>
      <Photo src={photos[0]} className="w-full h-[380px] shrink-0" />
      <div className="grid grid-cols-3 gap-[6px] mt-[6px]">
        {[1, 2, 3].map((i) => <Photo key={i} src={photos[i]} className="w-full h-[128px]" />)}
      </div>
      <div className="px-10 pt-5 flex-1 min-h-0 flex flex-col">
        <h1 className="text-[36px] leading-tight font-bold" style={{ fontFamily: 'Georgia, "Times New Roman", serif', color: NAVY }}>{copy.headline}</h1>
        <p className="text-[17px] text-slate-600 mt-1">{address}</p>
        <p className="mt-2 inline-block text-[16px] font-semibold" style={{ color: NAVY }}>{specs}</p>
        <div className="mt-3 grid grid-cols-[1fr_250px] gap-8 flex-1 min-h-0 overflow-hidden">
          <p className="text-[14.5px] leading-[1.55] text-slate-700">{copy.flyer_body}</p>
          <ul className="space-y-1.5 text-[14px]">
            {copy.highlights.slice(0, 6).map((h) => (
              <li key={h} className="flex gap-2"><span style={{ color: GOLD }}>◆</span><span>{h}</span></li>
            ))}
            {s.openHouse && <li className="mt-3 p-2 rounded text-[14px] font-semibold text-white" style={{ background: NAVY }}>Open house: {s.openHouse}</li>}
          </ul>
        </div>
      </div>
      <div className="px-10 py-3 border-t-4 shrink-0" style={{ borderColor: GOLD }}>
        <AgentBlock agent={agent} qr={qr} />
        <p className="mt-2 text-[9px] text-slate-400">Information deemed reliable but not guaranteed. Buyer to verify all information. Equal Housing Opportunity.</p>
      </div>
    </div>
  );
}

function Postcard({ copy, s, photos, address, specs, agent, qr }: {
  copy: MarketingCopy; s: MarketingSettings; photos: string[]; address: string; specs: string; agent: Agent; qr: string;
}) {
  const price = money(s.price);
  return (
    <div className="postcard-stack flex flex-col gap-6 bg-gray-50">
      {/* Front: 6 × 4 in */}
      <div className="w-[576px] h-[384px] relative overflow-hidden text-white" style={{ fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}>
        <Photo src={photos[0]} className="absolute inset-0 w-full h-full" />
        <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(10,25,45,0) 35%, rgba(10,25,45,0.9) 100%)' }} />
        <span className="absolute top-4 left-4 px-3 py-1 rounded-full text-[15px] font-extrabold tracking-widest text-slate-900" style={{ background: GOLD }}>{statusMeta(s.status).banner}</span>
        <div className="absolute bottom-4 left-5 right-5">
          <p className="text-[26px] font-bold leading-tight" style={{ fontFamily: 'Georgia, serif' }}>{copy.headline}</p>
          <p className="text-[14px] text-blue-100">{address}</p>
          <p className="text-[15px] font-semibold">{specs}{price ? ` · ${price}` : ''}</p>
        </div>
      </div>
      {/* Back */}
      <div className="w-[576px] h-[384px] grid grid-cols-[1fr_200px] bg-white text-slate-900 border border-dashed border-slate-300" style={{ fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}>
        <div className="p-5 flex flex-col">
          <p className="text-[13px] font-extrabold tracking-widest" style={{ color: GOLD }}>{statusMeta(s.status).banner} IN YOUR NEIGHBORHOOD</p>
          <p className="mt-2 text-[13px] leading-snug text-slate-700">{copy.print_ad}</p>
          {s.openHouse && <p className="mt-2 text-[13px] font-semibold" style={{ color: NAVY }}>Open house: {s.openHouse}</p>}
          <p className="mt-2 text-[12px] text-slate-600">Curious what your home is worth? Call or scan for a free home value report.</p>
          <div className="mt-auto flex items-center gap-3">
            {agent.photo && <Photo src={agent.photo} className="w-[52px] h-[52px] rounded-full object-top" />}
            <div className="text-[12px] leading-tight">
              <p className="font-bold text-[14px]">{agent.name}</p>
              <p>{agent.phone}</p>
              <p className="text-slate-500">{BROKERAGE.name}</p>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- generated QR */}
            {qr && <img src={qr} alt="QR code" className="w-[64px] h-[64px] ml-auto" />}
          </div>
        </div>
        <div className="border-l border-slate-200 p-4 flex flex-col justify-between text-[10px] text-slate-400">
          <div className="self-end w-[64px] h-[72px] border border-slate-300 flex items-center justify-center text-center">Postage</div>
          <div className="space-y-2">
            <div className="h-[1px] bg-slate-300" />
            <div className="h-[1px] bg-slate-300" />
            <div className="h-[1px] bg-slate-300" />
            <p>Mailing address</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── Studio ─────────────────────────

function CopyField({ label, value, onChange, rows = 4, limit }: { label: string; value: string; onChange: (v: string) => void; rows?: number; limit?: number }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-sm font-medium text-gray-700">{label}</span>
        <span className="flex items-center gap-3">
          <span className={`text-xs ${limit && value.length > limit ? 'text-red-600 font-medium' : 'text-gray-400'}`}>{value.length}{limit ? ` / ${limit}` : ''}</span>
          <button type="button" onClick={() => navigator.clipboard.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}
            className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800">{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</button>
        </span>
      </div>
      <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} className={input} />
    </div>
  );
}

/**
 * Marketing studio: pick the photos, set the status, price and audience, and let the AI assistant draft the copy.
 * Mockups (flyer, postcard, social square, story) update live as the copy is edited; print or download them.
 */
export default function MarketingStudio({ id }: { id: string }) {
  const { user, profile, loading: authLoading, isAdmin, isBroker } = useAuth();
  const [opp, setOpp] = useState<ListingOpportunity | null>(null);
  const [photos, setPhotos] = useState<ListingPhoto[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [settings, setSettings] = useState<MarketingSettings | null>(null);
  const [copy, setCopy] = useState<MarketingCopy | null>(null);
  const [generatedBy, setGeneratedBy] = useState<MarketingKit['generatedBy']>(null);
  const [tab, setTab] = useState<Tab>('flyer');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [qr, setQr] = useState('');
  const [calendarMsg, setCalendarMsg] = useState('');

  const agent: Agent = useMemo(() => {
    const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || BROKERAGE.agent;
    const isMarc = name === BROKERAGE.agent;
    return {
      name,
      phone: profile?.phone || (isMarc ? BROKERAGE.phone : ''),
      email: user?.email ?? '',
      photo: profile?.avatar_url || (isMarc ? '/marc-spencer.jpg' : null),
    };
  }, [profile, user]);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const [{ data: o, error: e }, { data: ph }] = await Promise.all([
        supabase.from('fanc_listing_opportunities').select('*').eq('id', id).maybeSingle(),
        supabase.from('fanc_listing_photos').select('*').eq('opportunity_id', id).order('sort').order('created_at'),
      ]);
      if (cancelled) return;
      if (e || !o) return setError(e?.message || 'This opportunity was not found, or you do not have access to it.');
      const opportunity = o as ListingOpportunity;
      const list = ((ph ?? []) as ListingPhoto[]).filter((p) => !PRIVATE_SHOTS.includes(shotKeyOf(p.caption) ?? ''));
      const kit = (opportunity.marketing_kit ?? null) as MarketingKit | null;
      const price = opportunity.estimated_value ?? opportunity.price_expectation;
      setOpp(opportunity);
      setPhotos(list);
      setSettings({
        status: 'just_listed', audience: '', price: price ? String(price) : '', openHouse: '', link: SITE_URL, instructions: '',
        photoOrder: list.slice(0, 5).map((p) => p.id),
        ...kit?.settings,
      });
      setCopy(kit?.copy ?? null);
      setGeneratedBy(kit?.generatedBy ?? null);
      setUrls(await photoUrls(list));
    })();
    return () => {
      cancelled = true;
    };
  }, [authLoading, id]);

  useEffect(() => {
    const link = settings?.link?.trim();
    if (!link) return;
    let cancelled = false;
    QRCode.toDataURL(link, { margin: 1, width: 300 }).then((d) => !cancelled && setQr(d)).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [settings?.link]);

  const visit = (opp?.visit_data ?? {}) as VisitData;
  const area = useMemo(() => (opp ? areaBackground({ county: opp.county, city: opp.city }, visit.subdivision) : null), [opp, visit.subdivision]);

  // Keep the kit (settings + edited copy) on the opportunity.
  const saveKit = useCallback(async (s: MarketingSettings, c: MarketingCopy | null, by: MarketingKit['generatedBy']) => {
    const kit: MarketingKit = { settings: s, copy: c, generatedAt: new Date().toISOString(), generatedBy: by };
    const { error: err } = await createClient().from('fanc_listing_opportunities').update({ marketing_kit: kit }).eq('id', id);
    if (err && /marketing_kit/.test(err.message)) setError('Run supabase-migrations/listing_visit.sql in Supabase to save marketing kits.');
  }, [id]);
  const loaded = useRef(false);
  useEffect(() => {
    if (!settings) return;
    if (!loaded.current) {
      loaded.current = true;
      return;
    }
    const t = setTimeout(() => saveKit(settings, copy, generatedBy), 2000);
    return () => clearTimeout(t);
  }, [settings, copy, generatedBy, saveKit]);

  if (!authLoading && !isAdmin && !isBroker) return <p className="text-gray-600">The marketing studio is for brokers.</p>;
  if (error && !opp) {
    return (
      <div>
        <Link href="/dashboard/listings" className="inline-flex items-center gap-1 text-sm text-blue-600 mb-4"><ArrowLeft size={16} /> Listing opportunities</Link>
        <p className="text-gray-600">{error}</p>
      </div>
    );
  }
  if (!opp || !settings || !area) return <p className="text-gray-500">Loading the marketing studio…</p>;

  const s = settings;
  const set = <K extends keyof MarketingSettings>(k: K, v: MarketingSettings[K]) => setSettings({ ...s, [k]: v });
  const working = copy ?? templateCopy(opp, visit, area, s);
  const setC = <K extends keyof MarketingCopy>(k: K, v: MarketingCopy[K]) => setCopy({ ...working, [k]: v });
  const ordered = [...s.photoOrder.map((pid) => photos.find((p) => p.id === pid)).filter(Boolean) as ListingPhoto[]];
  const photoSrcs = [...ordered, ...photos.filter((p) => !s.photoOrder.includes(p.id))].map((p) => urls[p.path]).filter(Boolean);
  const address = [opp.property_address, opp.city, opp.zip_code ? `NC ${opp.zip_code}` : 'NC'].filter(Boolean).join(', ');
  const specs = specsLine(opp, visit);
  const fileBase = (opp.property_address || 'listing').replace(/[^a-z0-9]+/gi, '-').toLowerCase();

  const togglePhoto = (pid: string) => set('photoOrder', s.photoOrder.includes(pid) ? s.photoOrder.filter((x) => x !== pid) : [...s.photoOrder, pid]);
  const makeHero = (pid: string) => set('photoOrder', [pid, ...s.photoOrder.filter((x) => x !== pid)]);

  const generate = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    const { data: { session } } = await createClient().auth.getSession();
    const res = await fetch('/api/listing-ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
      body: JSON.stringify({ opportunityId: opp.id, status: s.status, audience: s.audience, price: money(s.price), openHouse: s.openHouse, link: s.link, instructions: s.instructions, photoIds: s.photoOrder }),
    }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (res?.ok && j.copy) {
      setCopy(j.copy);
      setGeneratedBy('ai');
      setNotice(`Drafted by the AI assistant from your visit notes${j.photosUsed ? ` and ${j.photosUsed} photo${j.photosUsed === 1 ? '' : 's'}` : ''}. Review every fact before publishing.`);
    } else if (j.notConfigured) {
      setCopy(templateCopy(opp, visit, area, s));
      setGeneratedBy('template');
      setNotice(j.error);
    } else {
      setError(j.error || 'Couldn’t reach the AI assistant. Check your connection and try again.');
    }
  };

  const addToCalendar = async () => {
    setCalendarMsg('');
    const { error: err } = await createClient().from('fanc_marketing_posts').insert({
      kind: s.status, body: `${working.facebook_post}\n\n${working.hashtags.join(' ')}`.slice(0, 5000), link: s.link || null,
      platforms: ['facebook', 'instagram'], status: 'draft', deal_id: opp.deal_id,
    });
    setCalendarMsg(err ? err.message : 'Added to your content calendar as a draft.');
  };

  // The @page size follows the open tab, so print from the tab that shows the piece.
  const printPiece = () => window.print();

  const graphic = {
    banner: statusMeta(s.status).banner, headline: working.headline, specs, price: money(s.price), address,
    highlights: working.highlights, openHouse: s.openHouse, photos: photoSrcs.slice(0, 3), agent,
  };

  return (
    <div className="pb-10">
      {/* Print only the chosen piece, at its real size. */}
      <style>{`
        @media print {
          @page { margin: 0; size: ${tab === 'postcard' ? '6in 4in' : 'letter'}; }
          body * { visibility: hidden !important; }
          #print-area, #print-area * { visibility: visible !important; }
          #print-area { position: absolute; left: 0; top: 0; }
          #print-area .print-reset { transform: none !important; box-shadow: none !important; }
          #print-area .print-reset-height { height: auto !important; }
          #print-area .postcard-stack { gap: 0 !important; }
          #print-area .postcard-stack > * { break-after: page; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      <Link href={`/dashboard/listings/${opp.id}`} className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800 mb-3 print:hidden"><ArrowLeft size={16} /> Opportunity</Link>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 flex items-center gap-2"><Sparkles className="text-amber-500" /> Marketing studio</h1>
          <p className="text-gray-600 mt-1">{opportunityTitle(opp)}{specs ? ` · ${specs}` : ''}</p>
        </div>
        <Link href={`/dashboard/listings/${opp.id}/visit`} className="inline-flex items-center gap-2 px-3 py-2 border border-gray-300 rounded-lg text-sm hover:bg-gray-50"><ClipboardCheck size={16} /> Visit details</Link>
      </div>

      <div className="grid lg:grid-cols-[340px_1fr] gap-6 items-start">
        {/* ── Controls ── */}
        <aside className="space-y-4 lg:sticky lg:top-4">
          <section className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
            <h2 className="font-semibold text-gray-900">Campaign</h2>
            <div className="flex flex-wrap gap-1.5">
              {LISTING_STATUSES.map((x) => (
                <button key={x.value} type="button" onClick={() => set('status', x.value)} aria-pressed={s.status === x.value}
                  className={`px-2.5 py-1 rounded-full text-xs border ${s.status === x.value ? 'bg-slate-900 border-slate-900 text-white' : 'border-gray-300 text-gray-700'}`}>{x.label}</button>
              ))}
            </div>
            <label className="block text-sm"><span className="block text-gray-700 mb-1">Price</span><input inputMode="numeric" value={s.price} onChange={(e) => set('price', e.target.value)} placeholder="$" className={input} /></label>
            {(s.status === 'open_house' || s.openHouse) && (
              <label className="block text-sm"><span className="block text-gray-700 mb-1">Open house</span><input value={s.openHouse} onChange={(e) => set('openHouse', e.target.value)} placeholder="Sat, Dec 13 · 1–3 PM" className={input} /></label>
            )}
            <label className="block text-sm"><span className="block text-gray-700 mb-1">Write for</span>
              <select value={s.audience} onChange={(e) => set('audience', e.target.value)} className={input}>
                <option value="">Any buyer</option>
                {AUDIENCES.map((a) => <option key={a}>{a}</option>)}
              </select></label>
            <label className="block text-sm"><span className="block text-gray-700 mb-1">Link (posts & QR code)</span><input value={s.link} onChange={(e) => set('link', e.target.value)} className={input} /></label>
            <label className="block text-sm"><span className="block text-gray-700 mb-1">Ask the assistant</span>
              <textarea rows={3} value={s.instructions} onChange={(e) => set('instructions', e.target.value)} placeholder="e.g. Play up the sunset views from the dock. Keep it short and upbeat." className={input} /></label>
            <button type="button" onClick={generate} disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-amber-500 to-orange-500 text-white rounded-lg font-semibold hover:opacity-95 disabled:opacity-60">
              {busy ? <><Loader2 size={18} className="animate-spin" /> Writing… (about 30 seconds)</> : copy ? <><RefreshCw size={18} /> Rewrite with AI</> : <><Sparkles size={18} /> Write it with AI</>}
            </button>
            {notice && <p className="text-xs text-gray-600">{notice}</p>}
            {error && <p className="text-sm text-red-600">{error}</p>}
            {!copy && <p className="text-xs text-gray-500">Until then, the mockups use a quick draft from your visit notes.</p>}
            {generatedBy && <p className="text-[11px] text-gray-400">Current copy: {generatedBy === 'ai' ? 'AI draft (edited copy saves automatically)' : 'template draft'}</p>}
          </section>

          <section className="bg-white border border-gray-200 rounded-xl p-4">
            <h2 className="font-semibold text-gray-900">Photos</h2>
            <p className="text-xs text-gray-500 mb-2">Tap to use in the mockups, in order. ★ makes it the cover.</p>
            {photos.length ? (
              <ul className="grid grid-cols-3 gap-2">
                {photos.map((p) => {
                  const n = s.photoOrder.indexOf(p.id);
                  return (
                    <li key={p.id} className="relative">
                      <button type="button" onClick={() => togglePhoto(p.id)} aria-pressed={n >= 0} className={`block w-full rounded-md overflow-hidden ring-2 ${n >= 0 ? 'ring-blue-600' : 'ring-transparent opacity-70'}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- private signed URL */}
                        {urls[p.path] ? <img src={urls[p.path]} alt={p.caption ?? 'Photo'} className="w-full aspect-square object-cover" /> : <div className="w-full aspect-square bg-gray-100" />}
                      </button>
                      {n >= 0 && <span className="absolute top-1 left-1 w-5 h-5 rounded-full bg-blue-600 text-white text-[11px] flex items-center justify-center">{n + 1}</span>}
                      {n !== 0 && <button type="button" onClick={() => makeHero(p.id)} title="Make cover" className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 text-white text-[11px]">★</button>}
                      {p.caption && <span className="block text-[10px] text-gray-500 truncate mt-0.5">{p.caption}</span>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-gray-500">No photos yet. <Link href={`/dashboard/listings/${opp.id}/visit`} className="text-blue-600 underline">Take them on the visit</Link>.</p>
            )}
          </section>
        </aside>

        {/* ── Mockups ── */}
        <div className="min-w-0">
          <div className="flex flex-wrap gap-1 mb-4" role="tablist">
            {TABS.map((t) => (
              <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}
                className={`px-3 py-2 rounded-lg text-sm ${tab === t.value ? 'bg-blue-600 text-white font-medium' : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'}`}>{t.label}</button>
            ))}
          </div>

          {working.compliance_notes.length > 0 && tab !== 'copy' && (
            <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
              <p className="flex items-center gap-2 font-medium"><AlertTriangle size={16} /> Check before publishing</p>
              <ul className="mt-1 ml-6 list-disc">{working.compliance_notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </div>
          )}

          {tab === 'flyer' && (
            <>
              <div className="flex gap-2 mb-3">
                <button type="button" onClick={() => printPiece()} className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"><Printer size={16} /> Print / save as PDF</button>
                <span className="text-xs text-gray-500 self-center">Letter size, 8.5 × 11 in. Choose “Save as PDF” to send it to a print shop.</span>
              </div>
              <div id="print-area" className="max-w-[816px]">
                <Scaled width={816} height={1056}>
                  <Flyer copy={working} s={s} photos={photoSrcs} address={address} specs={specs} agent={agent} qr={qr} />
                </Scaled>
              </div>
            </>
          )}

          {tab === 'postcard' && (
            <>
              <div className="flex gap-2 mb-3">
                <button type="button" onClick={() => printPiece()} className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700"><Printer size={16} /> Print / save as PDF</button>
                <span className="text-xs text-gray-500 self-center">6 × 4 in “Just listed” neighbor mailer: front and back.</span>
              </div>
              <div id="print-area" className="max-w-[576px]">
                <Scaled width={576} height={384 * 2 + 24}>
                  <Postcard copy={working} s={s} photos={photoSrcs} address={address} specs={specs} agent={agent} qr={qr} />
                </Scaled>
              </div>
            </>
          )}

          {tab === 'square' && (
            <div className="grid xl:grid-cols-[540px_1fr] gap-6">
              <CanvasGraphic kind="square" data={graphic} filename={`${fileBase}-post.png`} />
              <div className="space-y-4">
                <CopyField label="Facebook post" value={working.facebook_post} onChange={(v) => setC('facebook_post', v)} rows={9} />
                <CopyField label="Instagram caption + hashtags" value={`${working.instagram_caption}\n\n${working.hashtags.join(' ')}`} onChange={(v) => {
                  const [cap, ...rest] = v.split(/\n\n(?=#)/);
                  setCopy({ ...working, instagram_caption: cap, hashtags: rest.join(' ').split(/\s+/).filter((h) => h.startsWith('#')) });
                }} rows={8} />
                <button type="button" onClick={addToCalendar} className="inline-flex items-center gap-2 px-3 py-2 border border-gray-300 rounded-lg text-sm hover:bg-gray-50"><CalendarPlus size={16} /> Add to my content calendar</button>
                {calendarMsg && <p className="text-sm text-gray-600">{calendarMsg}</p>}
              </div>
            </div>
          )}

          {tab === 'story' && (
            <div className="grid md:grid-cols-[360px_1fr] gap-6">
              <CanvasGraphic kind="story" data={graphic} filename={`${fileBase}-story.png`} />
              <div className="text-sm text-gray-600 space-y-2">
                <p>Vertical 9:16 for Instagram and Facebook Stories, or as the cover of a Reel.</p>
                <p>Edit the headline on the <button type="button" className="text-blue-600 underline" onClick={() => setTab('copy')}>All copy</button> tab; the graphic updates as you type.</p>
              </div>
            </div>
          )}

          {tab === 'copy' && (
            <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
              {working.compliance_notes.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
                  <p className="font-medium">Check before publishing</p>
                  <ul className="mt-1 ml-5 list-disc">{working.compliance_notes.map((n) => <li key={n}>{n}</li>)}</ul>
                </div>
              )}
              <div className="grid sm:grid-cols-2 gap-4">
                <CopyField label="Headline" value={working.headline} onChange={(v) => setC('headline', v)} rows={2} />
                <CopyField label="Subhead" value={working.subhead} onChange={(v) => setC('subhead', v)} rows={2} />
              </div>
              <CopyField label="Highlights (one per line)" value={working.highlights.join('\n')} onChange={(v) => setC('highlights', v.split('\n'))} rows={6} />
              <CopyField label="MLS public remarks" value={working.mls_remarks} onChange={(v) => setC('mls_remarks', v)} rows={7} limit={1000} />
              <CopyField label="Flyer description" value={working.flyer_body} onChange={(v) => setC('flyer_body', v)} rows={6} />
              <CopyField label="Print / newspaper ad" value={working.print_ad} onChange={(v) => setC('print_ad', v)} rows={3} />
              <CopyField label="Facebook post" value={working.facebook_post} onChange={(v) => setC('facebook_post', v)} rows={8} />
              <CopyField label="Instagram caption" value={working.instagram_caption} onChange={(v) => setC('instagram_caption', v)} rows={6} />
              <CopyField label="Hashtags" value={working.hashtags.join(' ')} onChange={(v) => setC('hashtags', v.split(/\s+/).filter(Boolean))} rows={2} />
              <div className="grid sm:grid-cols-2 gap-4">
                <CopyField label="Email subject" value={working.email_subject} onChange={(v) => setC('email_subject', v)} rows={2} limit={60} />
                <CopyField label="Text message" value={working.text_message} onChange={(v) => setC('text_message', v)} rows={2} limit={160} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
