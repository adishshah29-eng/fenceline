# The drone API and its simulators, for hosting. Build it from the top folder of the repo:
#   docker build -f drone/Dockerfile -t fenceline-drone .
FROM python:3.12-slim

# ArduPilot's own ready-made simulator (GPL-3.0). It runs as a separate program.
ARG ARDUCOPTER_URL=https://firmware.ardupilot.org/Copter/stable-4.7.3/SITL_x86_64_linux_gnu/arducopter
ADD --chmod=755 ${ARDUCOPTER_URL} /opt/arducopter

RUN useradd --create-home fenceline
WORKDIR /app/drone
COPY drone/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY shared/zones.json /app/shared/zones.json
COPY drone/api api
COPY drone/sim sim
RUN mkdir .sitl && chown fenceline .sitl
USER fenceline

ENV ARDUCOPTER_PATH=/opt/arducopter DRONE_API_HOST=0.0.0.0 DRONE_API_PORT=8001 MAX_SESSIONS=2
EXPOSE 8001
HEALTHCHECK CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/healthz', timeout=3)"
CMD ["python", "-m", "api.main"]
