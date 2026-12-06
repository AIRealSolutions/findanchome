#!/usr/bin/env bash
# Listing TV — image player for the ORIGINAL Raspberry Pi Zero W (and Zero / Pi 1).
#
# The original Zero W (ARMv6, 512 MB) can't run Chromium on current Raspberry Pi OS, so this
# player does not use a browser. The server renders every slide as a 1280x720 image
# (/api/frame/<slug>/<n>); the Pi downloads them to the SD card and shows them full-screen with
# `fbi` straight on the framebuffer. It uses very little memory, has no desktop to crash, and keeps
# playing the saved slides if Wi-Fi drops.
#
# Flash "Raspberry Pi OS Lite (32-bit)" with Raspberry Pi Imager (set Wi-Fi + SSH), then:
#   bash install-zero-w.sh https://tv.findanchome.com/display/123-oak-st
#
# Optional environment variables:
#   RESOLUTION=1280x720   TV_ON="0 8"   TV_OFF="0 21"   REBOOT="15 4"   CHECK_MIN=5
# (On a Zero 2 W, 3, 4 or 5 use install.sh instead for the animated browser version.)
set -euo pipefail

URL="${1:-}"
if [[ -z "$URL" ]]; then echo "Usage: bash install-zero-w.sh https://tv.findanchome.com/display/<slug>"; exit 1; fi
RESOLUTION="${RESOLUTION:-1280x720}"
TV_ON="${TV_ON:-0 8}"
TV_OFF="${TV_OFF:-0 21}"
REBOOT="${REBOOT:-15 4}"
CHECK_MIN="${CHECK_MIN:-5}"

echo "==> Installing packages"
sudo apt-get update
sudo apt-get install -y --no-install-recommends fbi curl cec-utils

echo "==> Saving display URL"
echo "URL=$URL" | sudo tee /etc/listing-tv.conf >/dev/null
echo "CHECK_MIN=$CHECK_MIN" | sudo tee -a /etc/listing-tv.conf >/dev/null

echo "==> Installing player"
sudo tee /usr/local/bin/listing-tv-player >/dev/null <<'PLAYER'
#!/usr/bin/env bash
# Downloads the slide images for the configured listing and shows them with fbi.
set -u
source /etc/listing-tv.conf
DIR=/var/lib/listing-tv
mkdir -p "$DIR"

# https://host/display/<slug>  ->  https://host/api/frames/<slug>?format=txt
ORIGIN=$(echo "$URL" | sed -E 's#^(https?://[^/]+).*#\1#')
SLUG=$(echo "$URL" | sed -E 's#.*/display/([^/?#]+).*#\1#')
[[ "$SLUG" == "$URL" ]] && SLUG=$(echo "$URL" | sed -E 's#.*[?&]l=([^&]+).*#\1#')
PLAYLIST="$ORIGIN/api/frames/$SLUG?format=txt"

FBI_PID=""
start_fbi() {
  [[ -n "$FBI_PID" ]] && kill "$FBI_PID" 2>/dev/null && wait "$FBI_PID" 2>/dev/null
  FBI_PID=""
  [[ -f "$DIR/current/secs" ]] || return
  local secs; secs=$(cat "$DIR/current/secs")
  setterm --cursor off --blank 0 > /dev/tty1 2>/dev/null || true
  # -a autozoom to the screen, -t seconds per slide, -T vt 1, --blend crossfade (ms)
  fbi -d /dev/fb0 -T 1 -a --noverbose --blend 700 -t "$secs" --cachemem 64 $(ls "$DIR"/current/*.png | sort -V) </dev/tty1 >/dev/null 2>&1 &
  FBI_PID=$!
}

sync_frames() {
  local tmp="$DIR/incoming" list ver secs total=0 n=0 i=0
  list=$(curl -fsS --max-time 30 "$PLAYLIST") || return 1
  ver=$(echo "$list" | head -n1 | sed 's/^version //')
  [[ -f "$DIR/current/version" && "$(cat "$DIR/current/version")" == "$ver" ]] && return 1
  rm -rf "$tmp"; mkdir -p "$tmp"
  while read -r secs url; do
    [[ -z "$url" ]] && continue
    curl -fsS --retry 3 --max-time 60 -o "$tmp/$(printf %03d "$i").png" "$url" || { rm -rf "$tmp"; return 1; }
    total=$((total + secs)); n=$((n + 1)); i=$((i + 1))
  done < <(echo "$list" | tail -n +2)
  [[ $n -gt 0 ]] || { rm -rf "$tmp"; return 1; }
  echo $(( (total + n / 2) / n )) > "$tmp/secs"   # fbi uses one duration for all slides: the average
  echo "$ver" > "$tmp/version"
  rm -rf "$DIR/previous"; [[ -d "$DIR/current" ]] && mv "$DIR/current" "$DIR/previous"
  mv "$tmp" "$DIR/current"
  return 0
}

start_fbi                              # show saved slides right away (works offline)
while true; do
  if sync_frames || { [[ -z "$FBI_PID" ]] && [[ -f "$DIR/current/secs" ]]; }; then start_fbi; fi
  # restart fbi if it died
  if [[ -n "$FBI_PID" ]] && ! kill -0 "$FBI_PID" 2>/dev/null; then FBI_PID=""; start_fbi; fi
  # check every CHECK_MIN minutes once we have slides; retry quickly on first boot
  if [[ -f "$DIR/current/secs" ]]; then sleep $(( ${CHECK_MIN:-5} * 60 )); else sleep 20; fi
done
PLAYER
sudo chmod +x /usr/local/bin/listing-tv-player

sudo tee /etc/systemd/system/listing-tv.service >/dev/null <<'UNIT'
[Unit]
Description=Listing TV image player
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/local/bin/listing-tv-player
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable listing-tv.service
# keep the login prompt off the TV
sudo systemctl disable getty@tty1.service || true

echo "==> Output resolution $RESOLUTION, no console blanking, no boot text"
CMDLINE=/boot/firmware/cmdline.txt; [[ -f $CMDLINE ]] || CMDLINE=/boot/cmdline.txt
grep -q "video=HDMI-A-1" "$CMDLINE" || sudo sed -i "1 s/\$/ video=HDMI-A-1:${RESOLUTION}@60/" "$CMDLINE"
grep -q "consoleblank=0" "$CMDLINE" || sudo sed -i '1 s/$/ consoleblank=0 vt.global_cursor_default=0 quiet loglevel=3/' "$CMDLINE"

echo "==> Turn off Wi-Fi power saving"
if [[ -d /etc/NetworkManager/conf.d ]]; then
  printf '[connection]\nwifi.powersave = 2\n' | sudo tee /etc/NetworkManager/conf.d/wifi-powersave-off.conf >/dev/null
fi

echo "==> Schedule: TV on/off via HDMI-CEC, nightly reboot"
CRON=$(mktemp)
sudo crontab -l 2>/dev/null | grep -v "listing-tv" > "$CRON" || true
cat >> "$CRON" <<EOF
$TV_ON * * * echo 'on 0' | cec-client -s -d 1 >/dev/null 2>&1   # listing-tv
$TV_ON * * * echo 'as' | cec-client -s -d 1 >/dev/null 2>&1     # listing-tv (switch TV input to the Pi)
$TV_OFF * * * echo 'standby 0' | cec-client -s -d 1 >/dev/null 2>&1   # listing-tv
$REBOOT * * * /sbin/reboot   # listing-tv
EOF
sudo crontab "$CRON"; rm -f "$CRON"

echo "==> Hardware watchdog"
CONFIG=/boot/firmware/config.txt; [[ -f $CONFIG ]] || CONFIG=/boot/config.txt
grep -q "^dtparam=watchdog=on" "$CONFIG" || echo "dtparam=watchdog=on" | sudo tee -a "$CONFIG" >/dev/null
sudo sed -i 's/^#\?RuntimeWatchdogSec=.*/RuntimeWatchdogSec=15/' /etc/systemd/system.conf

cat <<EOF

✅ Done. Reboot to start:   sudo reboot

Change the listing (no reinstall):
   sudo sed -i 's#^URL=.*#URL=https://tv.findanchome.com/display/new-slug#' /etc/listing-tv.conf && sudo systemctl restart listing-tv
Logs:   journalctl -u listing-tv -f
SSH still works as normal; the login prompt is just hidden from the TV.
EOF
