/**
 * Build photos for /build.
 * Drop images in `public/build/` and list them here, e.g.
 *   { src: 'build/chassis.jpg', caption: 'first chassis' }
 * Entries without `src` show as empty "photo coming soon" slots.
 */
export interface BuildPhoto {
  src?: string;
  caption: string;
}

export const BUILD_PHOTOS: BuildPhoto[] = [
  { caption: 'the parts' },
  { caption: 'the chassis' },
  { caption: 'wiring' },
  { caption: 'first drive' },
  { caption: 'mapping the floor' },
  { caption: 'first delivery' },
];
