import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { parseHttpByteRange } from '@/lib/http-security';
import {
  assertProjectOwnership,
  getAuthenticatedMediaUser,
  invalidIdResponse,
  isValidEntityId,
  unauthorizedResponse,
} from '@/lib/server/request-auth';
import { readDb, resolveSafeStoragePath } from '@/lib/server/store';

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.mp4':
      return 'video/mp4';
    case '.mov':
      return 'video/quicktime';
    case '.webm':
      return 'video/webm';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.mp3':
      return 'audio/mpeg';
    default:
      return 'application/octet-stream';
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ projectId: string; filePath: string[] }> }
) {
  const user = await getAuthenticatedMediaUser(req);
  if (!user) return unauthorizedResponse();

  const { projectId, filePath } = await context.params;
  if (!isValidEntityId(projectId) || !Array.isArray(filePath) || filePath.length === 0) {
    return invalidIdResponse('Invalid project or file identifier.');
  }

  const db = await readDb();
  const project = db.projects.find((p) => p.id === projectId);
  const authError = assertProjectOwnership(project, user);
  if (authError) return authError;

  const relKey = `projects/${projectId}/${filePath.join('/')}`;
  let absPath: string;
  try {
    absPath = resolveSafeStoragePath(relKey);
  } catch {
    return NextResponse.json({ error: 'Invalid file path.' }, { status: 400 });
  }

  try {
    const stat = await fs.stat(absPath);
    if (!stat.isFile()) {
      return NextResponse.json({ error: 'File not found.' }, { status: 404 });
    }

    const mimeType = getMimeType(absPath);
    const range = req.headers.get('range');
    const securityHeaders = {
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, max-age=300',
    };

    if (range && mimeType.startsWith('video/')) {
      const parsedRange = parseHttpByteRange(range, stat.size);
      if (!parsedRange.ok) {
        return new NextResponse(null, {
          status: 416,
          headers: {
            'Content-Range': `bytes */${stat.size}`,
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      const { start, end, chunkSize } = parsedRange;
      const handle = await fs.open(absPath, 'r');
      try {
        const buffer = Buffer.alloc(chunkSize);
        const { bytesRead } = await handle.read(buffer, 0, chunkSize, start);
        const sliced = bytesRead === chunkSize ? buffer : buffer.subarray(0, bytesRead);
        const actualEnd = start + Math.max(0, bytesRead - 1);

        return new NextResponse(new Uint8Array(sliced), {
          status: 206,
          headers: {
            ...securityHeaders,
            'Content-Range': `bytes ${start}-${actualEnd}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(bytesRead),
            'Content-Type': mimeType,
          },
        });
      } finally {
        await handle.close().catch(() => undefined);
      }
    }

    const data = await fs.readFile(absPath);
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        ...securityHeaders,
        'Content-Type': mimeType,
        'Content-Length': String(stat.size),
        'Accept-Ranges': 'bytes',
      },
    });
  } catch {
    return NextResponse.json({ error: 'File not found.' }, { status: 404 });
  }
}
