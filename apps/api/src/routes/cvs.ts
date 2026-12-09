import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, type Deps } from '../app.js';
import { HttpError, notFound } from '../errors.js';
import { ALLOWED_MIME } from '../services/extract.js';
import { enqueue } from '../services/queue.js';

const Paste = z.object({ text: z.string().trim().min(50, 'Paste at least a few lines of your CV.').max(20000), title: z.string().trim().max(120).optional() });
const COLS = 'id, name, source, mime, size_bytes, status, error, analysis, created_at';

export async function cvRoutes(api: FastifyInstance, { db, storage }: Deps) {
  api.get('/cvs', async (req) => {
    const u = requireUser(req);
    const { rows } = await db.query(`SELECT ${COLS} FROM cvs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`, [u.id]);
    return { cvs: rows };
  });

  api.get('/cvs/:id', async (req) => {
    const u = requireUser(req);
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { rows } = await db.query(`SELECT ${COLS}, text FROM cvs WHERE id = $1 AND user_id = $2`, [id, u.id]);
    if (!rows[0]) throw notFound('CV not found');
    return { cv: rows[0] };
  });

  // Two ways in: JSON {text} for pasted text, or multipart with one file.
  api.post('/cvs', async (req, reply) => {
    const u = requireUser(req);
    if (req.isMultipart()) {
      const file = await req.file();
      if (!file) throw new HttpError(400, 'no_file', 'Attach a file.');
      const mime = file.mimetype;
      if (!(mime in ALLOWED_MIME)) throw new HttpError(415, 'bad_type', 'Upload a PDF, Word (.docx) or text file.');
      const buf = await file.toBuffer(); // throws FST_REQ_FILE_TOO_LARGE past the limit
      if (buf.length === 0) throw new HttpError(400, 'empty', 'The file is empty.');
      const key = `cvs/${u.id}/${randomUUID()}`; // random key: nothing the user typed ends up in the path
      await storage.put(key, buf, mime);
      const title = file.filename.replace(/[^\w .()-]/g, '_').slice(0, 120);
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO cvs (user_id, name, source, storage_key, mime, size_bytes, status) VALUES ($1, $2, 'upload', $3, $4, $5, 'pending') RETURNING id`,
        [u.id, title, key, mime, buf.length]);
      await enqueue(db, 'extract_cv', { cvId: rows[0].id });
      return reply.status(202).send({ id: rows[0].id, status: 'pending' });
    }
    const body = Paste.parse(req.body);
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO cvs (user_id, name, source, text, size_bytes, status) VALUES ($1, $2, 'paste', $3, $4, 'ready') RETURNING id`,
      [u.id, body.title || 'Pasted CV', body.text, Buffer.byteLength(body.text)]);
    await enqueue(db, 'analyse_cv', { cvId: rows[0].id });
    
    return reply.status(201).send({ id: rows[0].id, status: 'ready' });
  });

  api.delete('/cvs/:id', async (req) => {
    const u = requireUser(req);
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const { rows } = await db.query<{ storage_key: string | null }>('DELETE FROM cvs WHERE id = $1 AND user_id = $2 RETURNING storage_key', [id, u.id]);
    if (!rows[0]) throw notFound('CV not found');
    if (rows[0].storage_key) await storage.delete(rows[0].storage_key).catch((err) => api.log.warn({ err }, 'could not delete stored file'));
    return { ok: true };
  });
}
