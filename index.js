const express = require('express');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

const cancionesRoutes = require('./routes/canciones');
const contactoRoutes = require('./routes/contacto');

// Catálogo público y carga protegida de pistas (Admin)
app.use('/api/canciones', cancionesRoutes);

// Formulario de contacto / mensajes
app.use('/api/contacto', contactoRoutes);

// Carga la interfaz principal
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Franbeats CloudBeat corriendo en puerto ${PORT}`);
});