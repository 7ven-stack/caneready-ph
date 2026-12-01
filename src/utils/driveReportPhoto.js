import { fetchPhotoBlobForClipboard } from '../services/drivePhotosService.js';

export const DRIVE_REPORT_PHOTO_TYPE = 'application/x-caneready-drive-photo';
export const REPORT_PHOTO_LIMIT = 4;
export const REPORT_PHOTO_FULL = 'Report holds up to 4 photos. Drop onto a corner to replace its photo.';

export function findDriveReportPhoto(reference, drivePhotos) {
  if (!reference || reference.source !== drivePhotos?.activeSource ||
      typeof reference.id !== 'string' || typeof reference.category !== 'string') return null;
  for (const sender of drivePhotos.allSenders) {
    const photo = sender.photosByCategory[reference.category]?.find?.(({ id }) => id === reference.id);
    if (photo) return photo;
  }
  return null;
}

export async function importDriveReportPhoto(photo, source) {
  const blob = await fetchPhotoBlobForClipboard(photo, source);
  const name = photo.name.replace(/[<>:"/\\|?*]/g, '_').replace(/\.[^.]+$/, '').trim();
  return new File([blob], `${name || 'Drive photo'}.png`, { type: 'image/png' });
}

export function getDriveReportPhotoSlot(draft, id, slot) {
  if (draft.photos.includes(draft.drivePhotoFiles.get(id))) {
    return { error: 'This Drive photo is already in the report.' };
  }
  const used = draft.photos.map((file, index) => draft.photoPlacements.get(file)?.slot ?? index);
  const target = slot ?? Array.from({ length: REPORT_PHOTO_LIMIT }, (_, index) => index)
    .find((index) => !used.includes(index));
  if (target == null) return { error: REPORT_PHOTO_FULL };
  return { slot: target, replacing: used.indexOf(target) };
}

export function addDriveReportPhoto(draft, id, file, slot) {
  const target = getDriveReportPhotoSlot(draft, id, slot);
  if (target.error) return {};
  const photos = [...draft.photos];
  const photoPlacements = new Map(draft.photoPlacements);
  const drivePhotoFiles = new Map(draft.drivePhotoFiles).set(id, file);
  const arrows = { ...draft.arrows };
  const transforms = { ...draft.transforms };
  if (target.replacing >= 0) {
    photoPlacements.delete(photos[target.replacing]);
    photos[target.replacing] = file;
    delete arrows[target.replacing];
    delete transforms[`photo:${target.replacing}`];
  } else {
    photos.push(file);
  }
  photoPlacements.set(file, { slot: target.slot });
  return { photos, photoPlacements, drivePhotoFiles, arrows, transforms };
}
