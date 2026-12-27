FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --uid 10001 --create-home relay
COPY relay.py .
USER 10001:10001
EXPOSE 2525
CMD ["python", "relay.py"]
