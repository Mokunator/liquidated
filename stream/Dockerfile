# Always-on camera for the X stream. Chromium opens /live, ffmpeg sends RTMPS.
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    DISPLAY=:99 \
    STREAM_PAGE=https://playliqd.fun/live \
    STREAM_WIDTH=1280 \
    STREAM_HEIGHT=720 \
    STREAM_FPS=30 \
    STREAM_BITRATE=3500k

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    chromium \
    dbus-x11 \
    ffmpeg \
    fonts-liberation \
    fonts-noto-core \
    pulseaudio \
    pulseaudio-utils \
    xvfb \
    x11-utils \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /tmp/.X11-unix \
    && chmod 1777 /tmp/.X11-unix

RUN useradd --create-home --uid 1000 stream
WORKDIR /stream
COPY stream/start.sh /stream/start.sh
RUN chmod +x /stream/start.sh && chown -R stream:stream /stream /home/stream
USER stream
ENV HOME=/home/stream

CMD ["/stream/start.sh"]
