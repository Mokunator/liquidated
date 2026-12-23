#!/bin/bash
# Keep the /live camera open and, when X keys are present, push the picture to X.
set -u

WIDTH="${STREAM_WIDTH:-1280}"
HEIGHT="${STREAM_HEIGHT:-720}"
FPS="${STREAM_FPS:-30}"
BITRATE="${STREAM_BITRATE:-3500k}"
PAGE="${STREAM_PAGE:-https://playliqd.fun/live}"
DISPLAY_NUM="${DISPLAY:-:99}"
export DISPLAY="$DISPLAY_NUM"
export PULSE_SINK=stream
export XDG_RUNTIME_DIR=/tmp/xdg

log() { printf '%s %s\n' "$(date -u +'%H:%M:%S')" "$*"; }

cleanup() {
  pkill -TERM -P $$ >/dev/null 2>&1 || true
  pulseaudio --kill >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

start_display() {
  if xdpyinfo -display "$DISPLAY" >/dev/null 2>&1; then return; fi
  Xvfb "$DISPLAY" -screen 0 "${WIDTH}x${HEIGHT}x24" -ac +extension GLX +render -noreset &
  for _ in $(seq 1 50); do
    xdpyinfo -display "$DISPLAY" >/dev/null 2>&1 && return
    sleep 0.1
  done
  log "Xvfb did not start"
  exit 1
}

start_audio() {
  pulseaudio --kill >/dev/null 2>&1 || true
  mkdir -p "$XDG_RUNTIME_DIR"
  chmod 700 "$XDG_RUNTIME_DIR"
  pulseaudio --start --exit-idle-time=-1 --disallow-exit --disable-shm
  for _ in $(seq 1 25); do
    pactl info >/dev/null 2>&1 && break
    sleep 0.2
  done
  pactl load-module module-null-sink sink_name=stream sink_properties=device.description=stream >/dev/null
  pactl set-default-sink stream
  pactl set-default-source stream.monitor
}

start_browser() {
  chromium \
    --no-sandbox \
    --disable-dev-shm-usage \
    --disable-gpu-sandbox \
    --no-first-run \
    --no-default-browser-check \
    --disable-infobars \
    --disable-session-crashed-bubble \
    --disable-features=Translate,MediaRouter \
    --autoplay-policy=no-user-gesture-required \
    --use-gl=angle \
    --use-angle=swiftshader \
    --enable-unsafe-swiftshader \
    --ignore-gpu-blocklist \
    --enable-webgl \
    --window-size="${WIDTH},${HEIGHT}" \
    --window-position=0,0 \
    --kiosk \
    --app="$PAGE" \
    >/tmp/chromium.log 2>&1 &
  BROWSER_PID=$!
}

rtmp_target() {
  local url="${X_RTMP_URL:-}"
  local key="${X_STREAM_KEY:-}"
  if [[ -z "$url" || -z "$key" ]]; then
    return 1
  fi
  url="${url%/}"
  printf '%s/%s' "$url" "$key"
}

start_ffmpeg() {
  local target="$1"
  ffmpeg -hide_banner -loglevel warning \
    -thread_queue_size 1024 -f x11grab -draw_mouse 0 -video_size "${WIDTH}x${HEIGHT}" -framerate "$FPS" -i "$DISPLAY" \
    -thread_queue_size 1024 -f pulse -i stream.monitor \
    -c:v libx264 -preset veryfast -tune zerolatency -pix_fmt yuv420p \
    -b:v "$BITRATE" -maxrate "$BITRATE" -bufsize 7000k -g $((FPS * 2)) \
    -c:a aac -b:a 128k -ar 44100 -ac 2 \
    -f flv "$target" &
  ENCODER_PID=$!
}

alive() { kill -0 "$1" >/dev/null 2>&1; }

log "Starting stream camera ${WIDTH}x${HEIGHT} @ ${FPS}fps"
start_display
start_audio

while true; do
  log "Opening $PAGE"
  start_browser
  sleep 15

  if TARGET="$(rtmp_target)"; then
    log "Pushing RTMPS to X"
    start_ffmpeg "$TARGET"
    while alive "$BROWSER_PID" && alive "$ENCODER_PID"; do
      sleep 2
    done
    log "Camera or encoder stopped; restarting"
    kill "$ENCODER_PID" >/dev/null 2>&1 || true
  else
    log "X_RTMP_URL or X_STREAM_KEY is missing. Camera stays open until the keys are set."
    while alive "$BROWSER_PID"; do
      sleep 2
    done
    log "Browser stopped; restarting"
  fi

  kill "$BROWSER_PID" >/dev/null 2>&1 || true
  sleep 2
done
