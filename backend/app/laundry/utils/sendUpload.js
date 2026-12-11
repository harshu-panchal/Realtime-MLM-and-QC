import { uploadRoot } from './files.js';
import { HttpError } from './http.js';

/** Streams a stored upload to a signed-in admin. */
function sendUpload(res, relativePath) {
  return new Promise((resolve, reject) => {
    res.sendFile(
      relativePath,
      {
        // `root` keeps the path inside the upload folder.
        root: uploadRoot(),
        dotfiles: 'deny',
        cacheControl: false,
        headers: {
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      },
      (err) => {
        if (!err) return resolve();
        if (res.headersSent) return resolve();
        return reject(new HttpError(404, 'The file is not available'));
      },
    );
  });
}

export { sendUpload };
