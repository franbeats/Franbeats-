const { Router } = require('express');
const db = require('../db');

const pool = db.pool || db;
const router = Router();

router.post('/', async (req, res) => {
  try {
    const nombre = String(req.body?.nombre || '').trim();
    const email = String(req.body?.email || '').trim();
    const asunto = String(req.body?.asunto || '').trim();
    const mensaje = String(req.body?.mensaje || '').trim();

    if (!nombre || !email || !asunto || !mensaje) {
      return res.status(400).json({ error: 'Todos los campos son obligatorios.' });
    }

    const emailValido = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!emailValido) {
      return res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
    }

    const { rows } = await pool.query(
      `INSERT INTO mensajes_contacto (nombre, email, asunto, mensaje)
       VALUES ($1, $2, $3, $4)
       RETURNING id, nombre, email, asunto, creado_en`,
      [nombre, email, asunto, mensaje]
    );

    return res.status(201).json({
      ok: true,
      mensaje: 'Mensaje enviado con éxito.',
      data: rows[0]
    });
  } catch (err) {
    console.error('Error guardando mensaje de contacto:', err);
    return res.status(500).json({ error: 'Error interno al enviar el mensaje.' });
  }
});

module.exports = router;