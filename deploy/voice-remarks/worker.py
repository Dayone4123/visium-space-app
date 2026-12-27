"""One local CPU transcription per invocation. No client audio leaves this host."""
import hashlib
import http.client
import io
import json
import os
from pathlib import Path
import re
import socket
import ssl
import subprocess
import sys
import time
from urllib.parse import quote, urlparse


def sql(config, query):
    env = {**os.environ, **config['postgres']}
    result = subprocess.run(['psql', '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
                            input=query, env=env, capture_output=True, text=True, timeout=25)
    if result.returncode:
        raise RuntimeError('database_operation_failed')
    return result.stdout.strip()


def literal(value):
    if value is None:
        return 'NULL'
    return "'" + str(value).replace("'", "''") + "'"


def download(config, path):
    if not re.fullmatch(r'[a-f0-9-]+/projects/[a-f0-9-]+/(VISUALIZATIONS|LAYOUTS)/voice-remarks/[a-f0-9-]+\.(webm|m4a|ogg)', path):
        raise RuntimeError('invalid_audio_path')
    endpoint = urlparse(config['storage_url'])
    if endpoint.scheme != 'https' or not endpoint.hostname:
        raise RuntimeError('invalid_storage_config')
    connection = http.client.HTTPSConnection(endpoint.hostname, 443, timeout=30, context=ssl.create_default_context())
    # Keep TLS certificate/Host verification while connecting only to this VPS.
    connection._create_connection = lambda address, timeout=None, source_address=None: socket.create_connection(('127.0.0.1', 443), timeout)
    connection.request('GET', '/storage/v1/object/authenticated/project-files/' + quote(path, safe='/'),
                       headers={'Authorization': 'Bearer ' + config['storage_key'], 'apikey': config['storage_key']})
    response = connection.getresponse()
    try:
        if response.status != 200:
            raise RuntimeError('audio_unavailable')
        content = response.read(10485761)
        if not 400 <= len(content) <= 10485760:
            raise RuntimeError('audio_size_limit')
        return content
    finally:
        connection.close()


def decode_bounded(content):
    import av
    import numpy as np
    # Streaming decode avoids allocating an unbounded decoded audio array.
    blocks, length = [], 0
    with av.open(io.BytesIO(content)) as container:
        resampler = av.AudioResampler(format='s16', layout='mono', rate=16000)
        for frame in container.decode(audio=0):
            for output in resampler.resample(frame):
                block = output.to_ndarray().flatten()
                length += block.size
                if length > 305 * 16000:
                    raise RuntimeError('audio_duration_limit')
                blocks.append(block)
        for output in resampler.resample(None):
            block = output.to_ndarray().flatten()
            length += block.size
            if length > 305 * 16000:
                raise RuntimeError('audio_duration_limit')
            blocks.append(block)
    if not blocks or length < 4000:
        raise RuntimeError('empty_audio')
    return np.concatenate(blocks).astype(np.float32) / 32768.0


def recognize(content, model_path):
    import onnxruntime
    onnxruntime.disable_telemetry_events()
    from faster_whisper import WhisperModel
    audio = decode_bounded(content)
    model = WhisperModel(model_path, device='cpu', compute_type='int8', cpu_threads=2, num_workers=1,
                         local_files_only=True)
    segments, _ = model.transcribe(audio, language='ru', beam_size=5, vad_filter=True,
                                   condition_on_previous_text=False, no_speech_threshold=0.6)
    text = ' '.join(segment.text.strip() for segment in segments).strip()
    if not text:
        raise RuntimeError('no_speech')
    return text[:24000]


def main():
    config = json.loads(Path('/etc/vizium-voice/config.json').read_text())
    raw = sql(config, 'SELECT public.claim_voice_remark_transcription();')
    if not raw or raw == 'null':
        return
    task = json.loads(raw)
    started = time.monotonic()
    text, error = None, None
    try:
        content = download(config, task['path'])
        if hashlib.sha256(content).hexdigest() != task['sha256']:
            raise RuntimeError('audio_hash_mismatch')
        text = recognize(content, config['model'])
    except Exception:
        # No filenames, transcripts, account identifiers or secrets in logs.
        error = 'recognition_failed'
    sql(config, 'SELECT public.finish_voice_remark_transcription(' + literal(task['id']) + '::uuid,' + literal(text) + ',' + literal(error) + ');')
    print(json.dumps({'status': 'failed' if error else 'done', 'seconds': round(time.monotonic() - started, 1)}))


if __name__ == '__main__':
    main()
