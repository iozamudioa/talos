FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg mesa-va-drivers vainfo ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY core.py server.py ./
ENV PYTHONUNBUFFERED=1 LIBVA_DRIVER_NAME=radeonsi VAAPI_DEVICE=/dev/dri/renderD128
CMD ["python", "server.py"]
