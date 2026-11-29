from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener

register_heif_opener(thumbnails=False)

MAX_BYTES = 10 * 1024 * 1024
MAX_PIXELS = 20_000_000
MAX_FRAMES = 200
MAX_ANIMATION_PIXELS = 80_000_000

ALLOWED_FORMATS = {
    "JPEG", "PNG", "WEBP", "GIF", "AVIF", "HEIF", "BMP", "TIFF",
}

ANIMATED_FORMATS = {
    "GIF": ("gif", "image/gif"),
    "PNG": ("png", "image/png"),
    "WEBP": ("webp", "image/webp"),
}

def prepare_animated_thumbnail(data):
    frames = []
    durations = []

    with Image.open(BytesIO(data)) as original:
        source_format = original.format
        loop = original.info.get("loop")
        first_frame = 1 if original.info.get("default_image", False) else 0

        for index in range(first_frame, original.n_frames):
            original.seek(index)
            original.load()

            frame = ImageOps.exif_transpose(original).convert("RGBA")
            frame.thumbnail((480, 480))
            frame.info.clear()

            frames.append(frame)
            durations.append(int(original.info.get("duration", 100)))

    if loop is None:
        webp_loop = 1
    elif source_format == "GIF" and loop != 0:
        webp_loop = min(int(loop) + 1, 65535)
    else:
        webp_loop = int(loop)

    output = BytesIO()
    frames[0].save(
        output,
        format="WEBP",
        save_all=True,
        append_images=frames[1:],
        duration=durations,
        loop=webp_loop,
        quality=75,
        method=4,
    )

    result = output.getvalue()
    return result if len(result) <= 2 * 1024 * 1024 else None

def prepare_image(file):
    data = file.read(MAX_BYTES + 1)

    if not data or len(data) > MAX_BYTES:
        raise ValueError("Image must be between 1 byte and 10 MB")

    try:
        with Image.open(BytesIO(data)) as original:
            source_format = original.format
            if source_format not in ALLOWED_FORMATS:
                raise ValueError(
                    "Allowed formats are JPEG, PNG, WebP, GIF, AVIF,"
                    "HEIC/HEIF, BMP and TIFF"
            )

            if original.width * original.height > MAX_PIXELS:
                raise ValueError("Image must be max 20 megapixels")

            animated = bool(getattr(original, "is_animated", False))

            if source_format == "TIFF" and original.n_frames > 1:
                raise ValueError("Only single-page TIFFs are supported")

            if animated and source_format not in ANIMATED_FORMATS:
                if source_format != "HEIF":
                    raise ValueError("Only GIF, PNG or WebP are supported for animated images")
                animated = False

            keep_original = (
                original.format == "JPEG"
                and not any(
                    original.info.get(key)
                    for key in ("exif", "icc_profile", "xmp")
                )
            )

            if animated:
                frame_count = 0
                total_pixels = 0

                while True:
                    frame_count += 1
                    pixels = original.width * original.height
                    total_pixels += pixels

                    if pixels > MAX_PIXELS:
                        raise ValueError("Image must be max 20 megapixels")
                    if frame_count > MAX_FRAMES:
                        raise ValueError("Animation must have at most 200 frames")
                    if total_pixels > MAX_ANIMATION_PIXELS:
                        raise ValueError("Animation is too large when decoded")

                    original.load()

                    try:
                        original.seek(original.tell() + 1)
                    except EOFError:
                        break

                first_frame = (1 if original.info.get("default_image", False) else 0)
                original.seek(first_frame)

            original.load()
            rgba = ImageOps.exif_transpose(original).convert("RGBA")
            image = Image.new("RGB", rgba.size, "white")
            image.paste(rgba, mask=rgba.getchannel("A"))

    except (UnidentifiedImageError, OSError, EOFError, Image.DecompressionBombError):
        raise ValueError("Cannot read image") from None

    if animated:
        full_image = data
        extension, mime_type = ANIMATED_FORMATS[source_format]
    else:
        extension = "jpg"
        mime_type = "image/jpeg"

        if keep_original:
            full_image = data
        else:
            full = BytesIO()
            image.save(full, format="JPEG", quality=85)
            full_image = full.getvalue()

    if len(full_image) > MAX_BYTES:
        raise ValueError("Processed image larger than 10 MB")

    thumbnail = image.copy()
    thumbnail.thumbnail((480, 480))

    small = BytesIO()
    thumbnail.save(small, format="JPEG", quality=75)

    animated_thumbnail = (prepare_animated_thumbnail(data) if animated else None)

    return {
        "image": full_image,
        "thumbnail": small.getvalue(),
        "animated_thumbnail": animated_thumbnail,
        "width": image.width,
        "height": image.height,
        "mime_type": mime_type,
        "extension": extension,
    }