FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DB_PATH=/data/itc_bot.db WEB_PORT=8080
WORKDIR /srv/itc
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY bot ./bot
COPY data ./data
COPY webapp ./webapp
COPY assets ./assets
RUN useradd -r -u 1000 itc && mkdir -p /data && chown itc /data
USER itc
VOLUME /data
EXPOSE 8080
CMD ["python", "-m", "bot.main"]
