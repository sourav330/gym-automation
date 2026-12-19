import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";

const PHOTO_SIZE = 480; // photos are cropped to a square and shrunk to this size

// Photos already loaded in this session, so a row does not fetch twice.
const photoCache = new Map();

/* Cuts the middle square out of the picked image and saves it as a small JPEG
   (about 50 KB), so uploads stay fast even on mobile data. */
function resizeImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Please choose an image file."));
      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(url);
      const side = Math.min(img.width, img.height);
      const size = Math.min(side, PHOTO_SIZE);
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      canvas
        .getContext("2d")
        .drawImage(
          img,
          (img.width - side) / 2,
          (img.height - side) / 2,
          side,
          side,
          0,
          0,
          size,
          size
        );
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read this photo. Try a JPG or PNG image."));
    };

    img.src = url;
  });
}

/* Gets a member's photo from the backend (needs the admin login).
   Returns "" while loading or when the member has no photo. */
export function useMemberPhoto(member, request) {
  const key = member?.photoKey || "";
  const id = member?.id;
  const [src, setSrc] = useState(() => photoCache.get(key) || "");

  useEffect(() => {
    if (!key || !request) {
      setSrc("");
      return undefined;
    }
    if (photoCache.has(key)) {
      setSrc(photoCache.get(key));
      return undefined;
    }

    let cancelled = false;
    request(`/members/${id}/photo`)
      .then(({ photo }) => {
        photoCache.set(key, photo);
        if (!cancelled) setSrc(photo);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [key, id, request]);

  return src;
}

/* Round photo of a member, or the first letter of the name if there is none. */
export function MemberAvatar({ member, request, size = 40 }) {
  const src = useMemberPhoto(member, request);

  return (
    <div
      className="rounded-full overflow-hidden bg-zinc-800 border border-zinc-700 flex items-center justify-center shrink-0 font-bold text-lime-400"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
    >
      {src ? (
        <img
          src={src}
          alt={member.name}
          className="w-full h-full object-cover"
        />
      ) : (
        (member.name || "?").trim().charAt(0).toUpperCase()
      )}
    </div>
  );
}

/* Choose / take a photo. `preview` is the picture to show (a data URL or ""),
   onPick gets the new small JPEG, onClear removes the photo. */
export function PhotoPicker({ preview, onPick, onClear }) {
  const fileInput = useRef(null);
  const [error, setError] = useState("");

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // lets the same photo be chosen again
    if (!file) return;

    setError("");
    try {
      onPick(await resizeImage(file));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="md:col-span-2">
      <label>Photo (optional)</label>

      <div className="flex items-center gap-4">
        <div className="w-24 h-24 rounded-full overflow-hidden bg-zinc-800 border border-zinc-700 flex items-center justify-center shrink-0">
          {preview ? (
            <img
              src={preview}
              alt="Member photo preview"
              className="w-full h-full object-cover"
            />
          ) : (
            <Camera size={28} className="text-gray-500" />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="primary-btn"
            onClick={() => fileInput.current?.click()}
          >
            {preview ? "Change Photo" : "Choose or Take Photo"}
          </button>

          {preview && (
            <button type="button" className="text-red-400" onClick={onClear}>
              Remove
            </button>
          )}
        </div>

        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFile}
        />
      </div>

      {error && (
        <p role="alert" className="text-red-400 text-sm mt-2">
          {error}
        </p>
      )}
    </div>
  );
}
