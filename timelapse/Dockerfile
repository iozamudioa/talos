ARG TIMELAPSE_BASE=registry.ioza.dev/ci/talos-vaapi:23c481b313ded53e
FROM ${TIMELAPSE_BASE}
COPY core.py server.py ./
CMD ["python", "server.py"]
