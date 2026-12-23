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
AUDIO_READY=0

log() { printf '%s %s\n' "$(date -u +'%H:%M:%S')" "$*"; }

cleanup() {
  pkill -TERM -P $$ >/dev/null 2>&1 || true
  pulseaudio --kill >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

start_display() {
  if xdpyinfo -display "$DISPLAY" >/dev/null 2>&1; then return; fi
  rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
  Xvfb "$DISPLAY" -screen 0 "${WIDTH}x${HEIGHT}x24" -ac +extension GLX +render -noreset &
  for _ in $(seq 1 50); do
    xdpyinfo -display "$DISPLAY" >/dev/null 2>&1 && return
    sleep 0.1
  done
  log "Xvfb did not start"
  exit 1
}

start_audio() {
  mkdir -p "$XDG_RUNTIME_DIR"
  chmod 700 "$XDG_RUNTIME_DIR"
  if [[ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]] && command -v dbus-launch >/dev/null 2>&1; then
    eval "$(dbus-launch --sh-syntax)"
  fi
  pulseaudio --kill >/dev/null 2>&1 || true
  pulseaudio --start --exit-idle-time=-1 --disallow-exit --disable-shm --log-target=stderr || true
  for _ in $(seq 1 40); do
    pactl info >/dev/null 2>&1 && break
    sleep 0.25
  done
  if ! pactl info >/dev/null 2>&1; then
    log "PulseAudio did not start. The stream will use silent audio until it recovers."
    AUDIO_READY=0
    return
  fi
  pactl load-module module-null-sink sink_name=stream sink_properties=device.description=stream >/dev/null || true
  pactl set-default-sink stream || true
  pactl set-default-source stream.monitor || true
  AUDIO_READY=1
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
  local audio_in=(-f lavfi -i anullsrc=channel_layout=stereo:sample_rate=44100)
  if [[ "${AUDIO_READY:-0}" == 1 ]] && pactl list short sources 2>/dev/null | grep -q 'stream.monitor'; then
    audio_in=(-thread_queue_size 1024 -f pulse -i stream.monitor)
  else
    log "Using silent audio for this encoder pass"
  fi
  ffmpeg -hide_banner -loglevel warning \
    -thread_queue_size 1024 -f x11grab -draw_mouse 0 -video_size "${WIDTH}x${HEIGHT}" -framerate "$FPS" -i "$DISPLAY" \
    "${audio_in[@]}" \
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
    while alive "$BROWSER_PID"; do
      log "Pushing RTMPS to X"
      start_ffmpeg "$TARGET"
      while alive "$BROWSER_PID" && alive "$ENCODER_PID"; do
        sleep 2
      done
      kill "$ENCODER_PID" >/dev/null 2>&1 || true
      if alive "$BROWSER_PID"; then
        log "Encoder stopped; reconnecting"
        sleep 2
      fi
    done
    log "Camera stopped; restarting"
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
