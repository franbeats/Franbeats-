const express = require('express');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const pool = require('../db');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

// Lee automáticamente CLOUDINARY_URL desde el entorno
cloudinary.config({ secure: true });

function requireAdmin(req, res, next) {
  const adminKey = req.headers['x-admin-key'];
  if (!process.env.ADMIN_UPLOAD_KEY || adminKey !== process.env.ADMIN_UPLOAD_KEY) {
    return res.status(401).json({ error: 'Acceso restringido a administrador' });
  }
  next();
}

function uploadBufferToCloudinary(buffer, folder = 'franbeats/tracks') {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { resource_type: 'video', folder },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
    stream.end(buffer);
  });
}

// Listar géneros
router.get('/generos', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, nombre_genero AS nombre FROM generos ORDER BY nombre_genero ASC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Error al obtener géneros:', err);
    res.status(500).json({ error: 'Error al obtener géneros' });
  }
});

// Listar canciones públicas del catálogo
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT c.id, c.titulo, c.artista, c.bpm, c.url_audio, c.duracion, g.nombre_genero AS genero
      FROM canciones c
      LEFT JOIN generos g ON c.genero_id = g.id
      ORDER BY c.id DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error('Error al obtener canciones:', err);
    res.status(500).json({ error: 'Error al obtener canciones' });
  }
});

// Subir nueva canción (solo Admin)
router.post('/', requireAdmin, upload.single('audio'), async (req, res) => {
  const { titulo, artista, bpm, genero_id, duracion } = req.body;
  let urlAudio = req.body.url_audio || req.body.audio_url;

  if (!titulo || !artista) {
    return res.status(400).json({ error: 'Faltan título o artista' });
  }

  try {
    if (req.file) {
      const uploaded = await uploadBufferToCloudinary(req.file.buffer);
      urlAudio = uploaded.secure_url;
    }

    if (!urlAudio) {
      return res.status(400).json({ error: 'Debes adjuntar un archivo de audio o indicar url_audio' });
    }

    const parsedGeneroId = genero_id ? Number(genero_id) : null;
    const formattedDuration = duracion
      ? String(duracion)
      : req.file?.size
        ? `${Math.max(1, Math.round(req.file.size / 16000))}s`
        : null;

    const result = await pool.query(
      `INSERT INTO canciones (titulo, artista, bpm, url_audio, genero_id, duracion)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [titulo, artista, Number(bpm) || 128, urlAudio, parsedGeneroId, formattedDuration]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Error subiendo canción:', err);
    res.status(500).json({ error: 'Error al guardar la canción' });
  }
});

module.exports = router;
