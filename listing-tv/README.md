# Listing TV

A "commercial" for a listing that plays on a TV from a Raspberry Pi. Buyers scan a QR code to ask an AI questions about the home, and their contact info comes to you as leads.

| URL | What it is |
|---|---|
| `/display/<slug>` | TV slideshow: hero, photos, highlights, location, HUD "how to buy", and a big QR code. Plain HTML, no framework, so a Pi Zero 2 W can run it. |
| `/ask/<slug>` | The phone chat the QR code opens. It answers only from the listing data and offers a showing/contact form. |
| `/admin` | Password-protected. Edit listings and see leads and every question buyers asked. |
| `/display/demo`, `/ask/demo` | Built-in sample listing, which works before Supabase is set up. |

## 1. Database (findanchome.com Supabase)
This app uses the **findanchome.com** database directly. Nothing is copied.
- **Listing facts** come from `fanc_properties`: title, address, price, beds/baths, sq ft, lot, year built, description, `amenities`, `images` and `virtual_tour_url`. Only `active` and `pending` listings show.
- **Agent and brokerage** come from `fanc_user_profiles` (the listing's `created_by`) and `fanc_brokerages`.
- **Photos:** entries in `images` that are full URLs are used as-is. Storage paths are signed from the `PROPERTY_PHOTO_BUCKET` bucket.
- **TV extras** live in the new `fanc_listing_tv` table: headline, location slide, AI notes, FAQs, HUD bid text and on/off.
- **Buyer questions** are logged in the new `fanc_tv_questions` table.
- **Leads** go into the existing `fanc_consultation_requests` intake. Its trigger creates or links the client in `fanc_clients` and logs activity, so QR-chat leads show up in your CRM like website leads.

- **Documents** live in the new `fanc_listing_documents` table plus a private `listing-documents` storage bucket. They're for disclosures, surveys, plats, HOA covenants and similar. Buyers open them through 10-minute signed links, each view is logged in `fanc_tv_document_events`, and you can require name and email first, which creates a CRM lead.

`supabase/schema.sql` holds the new tables. They have already been applied to the findanchome.com project. It is additive only and doesn't change any existing table.

## 2. Vercel → tv.findanchome.com
1. Push this folder to GitHub, then **Add New Project** in Vercel.
2. Set the environment variables from `.env.example`:
   - `SUPABASE_URL` (already filled in)
   - `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project Settings → API)
   - `ANTHROPIC_API_KEY`
   - `ADMIN_PASSWORD`
3. In Vercel go to **Settings → Domains** and add `tv.findanchome.com`. At GoDaddy, add a DNS record: **CNAME**, host `tv`, pointing to `cname.vercel-dns.com`.

## 3. Using it on findanchome.com
- **Property page button:** link to `https://tv.findanchome.com/ask/<property slug>`.
- **Inline chat on the property page:**
  ```html
  <iframe src="https://tv.findanchome.com/ask/PROPERTY-SLUG?embed=1"
          style="width:100%;height:560px;border:0;border-radius:12px" loading="lazy"></iframe>
  ```
  `?embed=1` hides the chat's header and photo. Framing is allowed only from the domains in `EMBED_ORIGINS`.
- **Documents:** in the admin, open a listing's **TV settings & AI notes** and upload PDFs under *Documents buyers can request*. When a buyer asks something like "can I see the disclosure?" or "is there a survey?", the AI attaches the matching document as a button. Buyers can also tap **📄 Documents** to see the full list.
- **TV settings:** go to `tv.findanchome.com/admin`. It lists your active and pending findanchome listings, and you add AI notes, FAQs and the location slide per listing. Keep editing price, photos and so on in your normal findanchome admin.

## 4. Raspberry Pi
1. Use **Raspberry Pi Imager** to flash **Raspberry Pi OS Lite (64-bit)**. In the Imager settings, set the hostname, user, **Wi-Fi** and **enable SSH**.
2. Boot the Pi with the TV connected, then SSH in and run:
   ```bash
   curl -O https://tv.findanchome.com/install.sh   # or copy pi/install.sh over with scp
   bash install.sh https://tv.findanchome.com/display/123-oak-st
   sudo reboot
   ```
The script sets up:
- Chromium in kiosk mode, restarting automatically if it crashes
- 720p output
- Swap
- Wi-Fi power-save off
- TV on at 8 AM and standby at 9 PM over HDMI-CEC
- A nightly reboot at 4:15 AM
- A hardware watchdog

To switch listings:
```bash
echo "https://tv.findanchome.com/display/new-slug" > ~/.listing-tv-url && sudo reboot
```

If the Pi boots without internet, the TV shows the last listing it loaded, or the sample listing on first boot.

## 5. Original Raspberry Pi Zero W (no browser)
The **original Pi Zero W** (ARMv6, 512 MB) can't run Chromium on current Raspberry Pi OS, so it can't use the browser setup in section 4. It uses an image player instead:

- `/api/frames/<slug>` returns the playlist (`?format=txt` gives a bash-friendly version).
- `/api/frame/<slug>/<n>` renders each slide as a 1280×720 PNG on Vercel. The slides are the same as the TV slideshow: hero, photos, highlights, location, details, HUD steps, and the big QR code. The brokerage bar and corner QR code are on every frame.
- The Pi saves the slides to the SD card and shows them with `fbi` on the framebuffer. It doesn't need a desktop or a browser. It checks for changes every 5 minutes and downloads only when the listing changes, so the slides keep playing if Wi-Fi drops.

To set it up:
1. Flash **Raspberry Pi OS Lite (32-bit)**. In the Imager settings, set the Wi-Fi and enable SSH.
2. SSH in and run:
   ```bash
   curl -O https://tv.findanchome.com/install-zero-w.sh
   bash install-zero-w.sh https://tv.findanchome.com/display/123-oak-st
   sudo reboot
   ```
The trade-offs are crossfades instead of the animated Ken Burns zoom, and one slide duration for every slide (the average).

To switch listings:
```bash
sudo sed -i 's#^URL=.*#URL=https://tv.findanchome.com/display/new-slug#' /etc/listing-tv.conf && sudo systemctl restart listing-tv
```

## Notes
- **NC advertising:** every slide shows the brokerage name in the bottom bar. Keep `brokerage` filled in.
- **Fair housing:** the AI is told not to discuss demographics, crime or school quality, and to route those questions to official sources and to you. Review the **Questions** tab now and then.
- **HUD listings:** the HUD slide describes the general process (owner-occupant priority, bids through a registered broker, as-is sale). Put the current bid period in **Bid period / deadline text**.
- **Display options:** `?l=<slug>` overrides the slug, and `?base=https://your-app` sets where the QR code points, which is useful for testing.
