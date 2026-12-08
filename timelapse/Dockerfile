ARG TIMELAPSE_BASE=registry.ioza.dev/ci/talos-vaapi:585d9759a8dfce73
FROM ${TIMELAPSE_BASE}
COPY core.py server.py ./
CMD ["python", "server.py"]
