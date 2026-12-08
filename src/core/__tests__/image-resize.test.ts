import { MAX_IMAGE_EDGE, planImageResize } from '../image-resize';

describe('planImageResize', () => {
  it('shrinks a 12 MP photo to the edge cap, keeping the aspect ratio', () => {
    expect(
      planImageResize({ width: 4032, height: 3024, mimeType: 'image/jpeg', filename: 'IMG_1.JPG' }),
    ).toEqual({
      format: 'jpeg',
      width: MAX_IMAGE_EDGE,
      height: 1536,
      mimeType: 'image/jpeg',
      filename: 'IMG_1.jpg',
    });
  });

  it('caps the longest edge of a portrait photo', () => {
    const plan = planImageResize({
      width: 3024,
      height: 4032,
      mimeType: 'image/jpeg',
      filename: 'a.jpg',
    });
    expect(plan).toMatchObject({ width: 1536, height: MAX_IMAGE_EDGE });
  });

  it('turns large HEIC into JPEG', () => {
    expect(
      planImageResize({ width: 5712, height: 4284, mimeType: 'image/heic', filename: 'shot.heic' }),
    ).toMatchObject({ format: 'jpeg', mimeType: 'image/jpeg', filename: 'shot.jpg' });
  });

  it('keeps PNG as PNG so transparency survives', () => {
    expect(
      planImageResize({ width: 3000, height: 1000, mimeType: 'image/PNG', filename: 'shot.png' }),
    ).toMatchObject({ format: 'png', mimeType: 'image/png', filename: 'shot.png', height: 683 });
  });

  it('leaves small images alone', () => {
    expect(
      planImageResize({ width: 2048, height: 1024, mimeType: 'image/jpeg', filename: 'a.jpg' }),
    ).toBeNull();
    expect(
      planImageResize({ width: 800, height: 600, mimeType: 'image/png', filename: 'a.png' }),
    ).toBeNull();
  });

  it('leaves possibly animated formats alone', () => {
    expect(
      planImageResize({ width: 4000, height: 3000, mimeType: 'image/gif', filename: 'a.gif' }),
    ).toBeNull();
    expect(
      planImageResize({ width: 4000, height: 3000, mimeType: 'image/webp', filename: 'a.webp' }),
    ).toBeNull();
  });

  it('leaves images of unknown size alone', () => {
    expect(planImageResize({ mimeType: 'image/jpeg', filename: 'a.jpg' })).toBeNull();
    expect(
      planImageResize({ width: 0, height: 3000, mimeType: 'image/jpeg', filename: 'a.jpg' }),
    ).toBeNull();
  });

  it('adds an extension when the name has none', () => {
    expect(
      planImageResize({ width: 4000, height: 4000, mimeType: 'image/jpeg', filename: 'photo' }),
    ).toMatchObject({ filename: 'photo.jpg' });
  });
});
