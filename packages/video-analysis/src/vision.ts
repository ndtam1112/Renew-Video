import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import type { AIProvider } from '@studio/ai';
import { ffmpeg } from '@studio/ffmpeg';
import { parseAiJson } from '@studio/shared';
import { z } from 'zod';

export interface FaceDetectionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FaceDetectionSummary {
  count: number;
  summary: string;
  boundingBoxes: FaceDetectionBox[];
}

function spawnPython(code: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('python', ['-c', code, ...args], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (exitCode) => {
      if (exitCode === 0) {
        resolve(stdout);
        return;
      }
      reject(new Error(stderr || `Python exited with code ${exitCode ?? -1}`));
    });
  });
}

async function runPythonJson<T>(code: string, args: string[]): Promise<T | null> {
  try {
    const stdout = await spawnPython(code, args);
    const trimmed = stdout.trim();
    if (!trimmed) {
      return null;
    }
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

export async function extractOcrTextFromImage(imagePath: string): Promise<string> {
  const python = String.raw`
import json
import sys

path = sys.argv[1]

def emit(text):
    print(json.dumps({"text": text}))

try:
    from paddleocr import PaddleOCR
    ocr = PaddleOCR(use_angle_cls=True, lang='en', show_log=False)
    result = ocr.ocr(path, cls=True)
    lines = []
    for block in result or []:
        for entry in block or []:
            if len(entry) >= 2:
                text = entry[1][0] if entry[1] else ''
                confidence = entry[1][1] if len(entry[1]) > 1 else 0
                if text and confidence >= 0.35:
                    lines.append(str(text))
    emit(" ".join(lines))
except Exception:
    try:
        import pytesseract
        from PIL import Image
        emit(pytesseract.image_to_string(Image.open(path)).strip())
    except Exception:
        emit("")
`;

  const result = await runPythonJson<{ text?: string }>(python, [imagePath]);
  return result?.text?.trim() ?? '';
}

export async function detectFacesFromImage(imagePath: string): Promise<FaceDetectionSummary> {
  const python = String.raw`
import json
import sys

path = sys.argv[1]

def emit(count, summary, boxes):
    print(json.dumps({"count": count, "summary": summary, "boundingBoxes": boxes}))

try:
    import cv2
    image = cv2.imread(path)
    if image is None:
        emit(0, "No readable image", [])
    else:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
        faces = cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(30, 30))
        boxes = []
        for (x, y, w, h) in faces:
            boxes.append({"x": int(x), "y": int(y), "width": int(w), "height": int(h)})
        count = len(boxes)
        summary = f"{count} face(s) detected" if count else "No face detected"
        emit(count, summary, boxes)
except Exception:
    emit(0, "Face detection unavailable", [])
`;

  const result = await runPythonJson<FaceDetectionSummary>(python, [imagePath]);
  return result ?? { count: 0, summary: 'Face detection unavailable', boundingBoxes: [] };
}

export async function detectObjectsFromImage(imagePath: string, provider: AIProvider): Promise<string[]> {
  const imageBase64 = await readFile(imagePath, { encoding: 'base64' });
  const raw = await provider.analyzeImage({
    systemPrompt: 'You are a precise local object detector for video frames.',
    prompt: [
      'List the most important visible objects in this frame.',
      'Return strict JSON as {"objects":["label1","label2"]}.',
      'Use short noun phrases only.',
      'Prefer concrete objects that matter for recreation.',
    ].join('\n'),
    imageBase64,
    json: true,
    maxTokens: 512,
  });

  const parsed = parseAiJson(
    raw,
    z.object({
      objects: z.array(z.string().trim().min(1)),
    }),
    `Object detection for ${imagePath}`,
  );

  return parsed.objects;
}

export async function summarizeMotionFromScene(videoPath: string, startMs: number, endMs: number): Promise<string> {
  const python = String.raw`
import json
import math
import sys

path = sys.argv[1]
start_ms = int(sys.argv[2])
end_ms = int(sys.argv[3])

def emit(summary):
    print(json.dumps({"summary": summary}))

try:
    import cv2
    capture = cv2.VideoCapture(path)
    if not capture.isOpened():
        emit("Motion analysis unavailable")
    else:
        fps = capture.get(cv2.CAP_PROP_FPS) or 30.0
        total = max(1, int((end_ms - start_ms) / 1000.0 * fps))
        sample_points = max(2, min(6, total))
        frame_indexes = []
        for index in range(sample_points):
            ratio = index / max(1, sample_points - 1)
            ms = start_ms + (end_ms - start_ms) * ratio
            frame_indexes.append(int((ms / 1000.0) * fps))
        last_gray = None
        deltas = []
        for frame_index in frame_indexes:
            capture.set(cv2.CAP_PROP_POS_FRAMES, frame_index)
            ok, frame = capture.read()
            if not ok:
                continue
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            if last_gray is not None:
                diff = cv2.absdiff(gray, last_gray)
                deltas.append(float(diff.mean()))
            last_gray = gray
        capture.release()
        if not deltas:
            emit("Low motion")
        else:
            avg = sum(deltas) / len(deltas)
            if avg < 4:
                emit("Low motion")
            elif avg < 10:
                emit("Moderate motion")
            else:
                emit("High motion")
except Exception:
    emit("Motion analysis unavailable")
`;

  const result = await runPythonJson<{ summary?: string }>(python, [videoPath, String(startMs), String(endMs)]);
  return result?.summary?.trim() ?? 'Motion analysis unavailable';
}

export async function fallbackSceneMotionSummary(videoPath: string): Promise<string> {
  const metadata = await ffmpeg.readMetadata(videoPath);
  return `Video ${metadata.width}x${metadata.height} at ${metadata.fps.toFixed(2)}fps, duration ${metadata.durationMs}ms.`;
}
