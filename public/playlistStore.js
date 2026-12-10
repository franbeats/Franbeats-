const STORAGE_KEY = 'franbeats_cloudbeat_playlists_v1';

export function getPlaylists() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function savePlaylists(playlists) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(playlists));
}

export function createPlaylist(nombre) {
  const cleanName = (nombre || '').trim();
  if (!cleanName) return null;

  const playlists = getPlaylists();
  const nueva = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    nombre: cleanName,
    trackIds: []
  };

  playlists.push(nueva);
  savePlaylists(playlists);
  return nueva;
}

export function addTrackToPlaylist(playlistId, trackId) {
  const playlists = getPlaylists().map((pl) => {
    if (pl.id !== playlistId) return pl;
    if (pl.trackIds.includes(trackId)) return pl;
    return { ...pl, trackIds: [...pl.trackIds, trackId] };
  });
  savePlaylists(playlists);
  return playlists;
}

export function removeTrackFromPlaylist(playlistId, trackId) {
  const playlists = getPlaylists().map((pl) => {
    if (pl.id !== playlistId) return pl;
    return { ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) };
  });
  savePlaylists(playlists);
  return playlists;
}

export function deletePlaylist(playlistId) {
  const playlists = getPlaylists().filter((pl) => pl.id !== playlistId);
  savePlaylists(playlists);
  return playlists;
}