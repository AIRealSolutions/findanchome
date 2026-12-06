#!/usr/bin/env bash
# Listing TV — Raspberry Pi kiosk installer
# Works on Pi Zero 2 W, 3, 4 and 5 with Raspberry Pi OS Lite (64-bit, Bookworm or newer).
#
# Usage (run as your normal user, not root):
#   bash install.sh https://tv.findanchome.com/display/123-oak-st
#
# Optional environment variables:
#   RESOLUTION=1280x720   (default; use 1920x1080 on Pi 4/5 if you like)
#   TV_ON="0 8"           (cron minute hour to turn TV on,   default 8:00 AM)
#   TV_OFF="0 21"         (cron minute hour to put TV in standby, default 9:00 PM)
#   REBOOT="15 4"         (nightly reboot time, default 4:15 AM)
set -euo pipefail

URL="${1:-}"
if [[ -z "$URL" ]]; then echo "Usage: bash install.sh https://your-app.vercel.app/display/<slug>"; exit 1; fi
if [[ $EUID -eq 0 ]]; then echo "Run as your normal user (the script uses sudo where needed)."; exit 1; fi

RESOLUTION="${RESOLUTION:-1280x720}"
TV_ON="${TV_ON:-0 8}"
TV_OFF="${TV_OFF:-0 21}"
REBOOT="${REBOOT:-15 4}"
ME="$(whoami)"
HOME_DIR="$(eval echo ~"$ME")"

echo "==> Installing packages (a few minutes on a Zero 2 W)…"
sudo apt-get update
sudo apt-get install -y --no-install-recommends xserver-xorg x11-xserver-utils xinit openbox unclutter cec-utils curl
if apt-cache show chromium >/dev/null 2>&1; then sudo apt-get install -y --no-install-recommends chromium; BROWSER=chromium
else sudo apt-get install -y --no-install-recommends chromium-browser; BROWSER=chromium-browser; fi

echo "==> Saving display URL"
echo "$URL" > "$HOME_DIR/.listing-tv-url"

echo "==> Console autologin"
sudo raspi-config nonint do_boot_behaviour B2 || true

echo "==> Start X automatically on login (tty1 only)"
if ! grep -q "listing-tv" "$HOME_DIR/.bash_profile" 2>/dev/null; then
  cat >> "$HOME_DIR/.bash_profile" <<'EOF'
# listing-tv: start kiosk on the physical console
if [[ -z "${DISPLAY:-}" && "$(tty)" == "/dev/tty1" ]]; then startx -- -nocursor >/dev/null 2>&1; fi
EOF
fi

echo "==> Openbox autostart (Chromium kiosk with auto-restart)"
mkdir -p "$HOME_DIR/.config/openbox"
cat > "$HOME_DIR/.config/openbox/autostart" <<EOF
xset s off
xset s noblank
xset -dpms
unclutter -idle 0.5 -root &

PREFS="\$HOME/.config/chromium/Default/Preferences"
while true; do
  # clear "Chromium didn't shut down correctly" bubble after power loss
  [ -f "\$PREFS" ] && sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' "\$PREFS"
  $BROWSER --kiosk --noerrdialogs --disable-infobars --disable-session-crashed-bubble \\
    --disable-features=Translate,TranslateUI --overscroll-history-navigation=0 \\
    --check-for-update-interval=31536000 --autoplay-policy=no-user-gesture-required \\
    --enable-gpu-rasterization --ignore-gpu-blocklist --disk-cache-size=52428800 \\
    "\$(cat \$HOME/.listing-tv-url)"
  sleep 3
done
EOF

echo "==> Output resolution: $RESOLUTION"
CMDLINE=/boot/firmware/cmdline.txt; [[ -f $CMDLINE ]] || CMDLINE=/boot/cmdline.txt
if ! grep -q "video=HDMI-A-1" "$CMDLINE"; then
  sudo sed -i "1 s/\$/ video=HDMI-A-1:${RESOLUTION}@60/" "$CMDLINE"
fi

echo "==> Swap (helps Zero 2 W / Pi 3 with 512MB–1GB RAM)"
if [[ -f /etc/dphys-swapfile ]]; then
  sudo sed -i 's/^#\?CONF_SWAPSIZE=.*/CONF_SWAPSIZE=512/' /etc/dphys-swapfile
  sudo systemctl restart dphys-swapfile || true
fi

echo "==> Turn off Wi-Fi power saving (prevents dropouts)"
sudo tee /etc/NetworkManager/conf.d/wifi-powersave-off.conf >/dev/null <<'EOF' || true
[connection]
wifi.powersave = 2
EOF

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

echo "==> Enable hardware watchdog (auto-reboot if the Pi locks up)"
CONFIG=/boot/firmware/config.txt; [[ -f $CONFIG ]] || CONFIG=/boot/config.txt
grep -q "^dtparam=watchdog=on" "$CONFIG" || echo "dtparam=watchdog=on" | sudo tee -a "$CONFIG" >/dev/null
sudo sed -i 's/^#\?RuntimeWatchdogSec=.*/RuntimeWatchdogSec=15/' /etc/systemd/system.conf

cat <<EOF

✅ Done. Reboot to start the display:   sudo reboot

Change the listing later (no reinstall needed):
   echo "https://tv.findanchome.com/display/new-slug" > ~/.listing-tv-url && sudo reboot
Test the TV remote control (CEC):
   echo 'scan' | cec-client -s -d 1
EOF
