# Files and videos (Stage 3)

Course materials use two services. Both default to in-memory fakes, so development and tests need no accounts.

| What | Service | Setting |
|---|---|---|
| Documents, images, course thumbnails | Cloudflare R2 (private bucket) | `STORAGE_DRIVER=r2` |
| Videos | Bunny Stream | `VIDEO_DRIVER=bunny` |

The server refuses to start in production with the fake drivers.

## How an upload works

The server never handles the file bytes. The browser uploads straight to the storage service with a short-lived link.

1. `POST /modules/:id/materials` with the title, `kind` (`file` or `video`), `fileName`, `mimeType` and `size`.
   The server checks the type whitelist and size, creates the material as `pending`, and returns an `upload` object.
2. Files: the browser sends `PUT` to `upload.url` with the headers in `upload.headers` and the file as the body.
   Videos: the browser uploads to `upload.endpoint` with the TUS protocol and the headers in `upload.headers`.
3. `POST /materials/:id/complete` makes the server check the upload. Files must have the declared size and the right first bytes for their type (a web page renamed to `.pdf` is rejected and deleted). Videos must exist on the host.
4. `PATCH /materials/:id` with `{ "status": "published" }` makes it visible to students. Only verified uploads can be published.
5. Students call `GET /materials/:id/access`. For view-only materials they get page images (PDF), an inline link (image) or a player link (video); for materials with `allowDownload` they get a download link that expires in 5 minutes. See the view-only section below.

If a link expires or an upload fails, `POST /materials/:id/upload-url` issues a new one.

## View-only mode (protecting materials from download)

Every material is **view-only for students by default**.

- **Videos:** students get only a signed player link, never the video file. Playback uses Bunny token authentication.
- **PDFs:** when a PDF is verified, the server turns each page into an image in the background (up to 300 pages). Students receive only those page images through `GET /materials/:id/pages`, in groups of up to 50. They never receive the PDF file or a download link.
- **Images:** students get an inline link, with no download button offered.
- **Watermark:** every student response includes `watermark.text` (their name and email). The frontend must draw it faintly over each page, image and video. This is what makes a leaked copy traceable.
- **Allow download:** an instructor or SuperAdmin can set `allowDownload: true` on a document or image, for example for a handout. Students then get a normal download link. Videos can never be downloadable.
- **Word, PowerPoint, Excel and text files** cannot be shown without downloading, so they must be created with `allowDownload: true`. To keep slides view-only, export them to PDF first.
- **Staff** (SuperAdmin and the assigned instructor) can always download the original and see no watermark.
- **Rate limit:** one signed-in user can make at most 300 access/page requests per 10 minutes (`MATERIAL_VIEW_RATE_LIMIT_MAX`), which slows anyone trying to scrape a whole course.

What this cannot stop: screenshots, phone photos of the screen, and screen recording. A determined person can also read the page images from the browser's network tab, and the frontend watermark can be removed by someone who edits the page. Burning the watermark into the images on the server would be harder to remove, but it costs more CPU and bandwidth, so it is not built yet.

If a PDF cannot be converted (damaged, password-protected, or over 300 pages), its view status becomes `failed`, students see `VIEW_FAILED`, and the instructor can re-upload it or call `complete` again to retry.

## Limits and allowed types

| | Limit | Allowed |
|---|---|---|
| Documents and images | 50 MB | pdf, doc, docx, ppt, pptx, xls, xlsx, txt, png, jpg, jpeg, webp, gif |
| Videos | 500 MB | mp4, m4v, mov, webm, mkv |
| Course thumbnails | 5 MB | png, jpg, jpeg, webp, gif |

SVG, HTML, scripts and archives are not allowed. The list lives in `src/utils/fileTypes.js`. For materials with `allowDownload`, only PDFs and images may open inside the browser; every other type downloads.

## Who can do what

- **SuperAdmin:** everything, in every module.
- **Instructor assigned to the module:** add, edit, publish, archive, reorder, and read all materials of that module, including drafts.
- **Other instructors:** no access to that module's materials.
- **Student:** published and verified materials of modules they own (a single-module purchase, or a full course, or a grant). Revoking an enrollment removes access.

Materials are archived, never deleted. Only an unverified upload can be discarded (`DELETE /materials/:id`).

## Setting up Cloudflare R2

1. Create an R2 bucket. Keep it **private** (no public access, no custom public domain). In the bucket settings, leave the **r2.dev public address disabled** and add no custom domain. (`npm run check:storage` can only test the storage address, which answers an unsigned request with 400; it cannot see a public r2.dev address.)
2. Create an API token with Object Read and Write on that bucket only. Note the account id, access key id and secret.
3. Add a CORS policy to the bucket so browsers can upload and download from your site:

```json
[
  {
    "AllowedOrigins": ["https://your-frontend.example", "http://localhost:3000"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

4. Set in `.env`: `STORAGE_DRIVER=r2`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.

## Setting up Bunny Stream

1. Create a Video Library. Note its **Library ID** and **API key**.
2. In the library security settings turn on **Token Authentication** and note the token key. Turn off MP4 fallback and original-file downloads, and restrict allowed referrers to your site.
3. Set in `.env`: `VIDEO_DRIVER=bunny`, `BUNNY_LIBRARY_ID`, `BUNNY_API_KEY`, `BUNNY_TOKEN_KEY`.

Playback links are signed per request and expire, so a copied link stops working. No web service can fully stop someone from screen-recording a video they are allowed to watch.

## Check that it works

After filling in `.env`, run:

```powershell
npm run check:storage
```

It talks to the real bucket and library and prints PASS or FAIL for each step: valid credentials, a signed upload, size enforcement, a signed download, a private bucket, server-side read/write, and for Bunny a test video plus a check that token authentication is on. It deletes everything it creates.

## Not verified against real accounts

The R2 and Bunny drivers were written from their public documentation and tested only through the fake drivers. Before launch, run one real upload, one download and one video playback in a test bucket and library, and check the Bunny status codes and signature format against the current Bunny documentation (`src/services/video/bunny.driver.js`).

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `UPLOAD_URL_TTL_SECONDS` | 900 | how long an upload link works |
| `DOWNLOAD_URL_TTL_SECONDS` | 300 | how long a download link works |
| `VIDEO_PLAYBACK_TTL_SECONDS` | 7200 | how long a playback link works |
| `MATERIAL_VIEW_RATE_LIMIT_MAX` | 300 | access/page requests per user per 10 minutes |

## Video upload from the instructor screen

The material form in **My Modules** accepts videos (MP4, M4V, MOV, WEBM, MKV, up to 500 MB). For a video the screen:

1. creates the material with `kind: "video"` (the server creates the video on the host and returns TUS upload details),
2. uploads the file in resumable pieces with `tus-js-client` to `upload.endpoint`, using `upload.headers` (a dropped connection continues where it stopped),
3. calls `POST /materials/:id/complete`.

The host may still be processing the video when step 3 happens. That is not an error: the material stays `pending` and the screen shows a **Check again** button, which repeats the call. Students see a video only when it is published and ready.

### Trying it without Bunny

`npm run dev:memory` serves a tiny stand-in for Bunny's upload endpoint at `/fake-video/tusupload` (see `DEVELOPMENT.md`). It marks the video ready as soon as all bytes arrive. Playback itself cannot be tried without a real video host, because the fake player link points nowhere.

Still unproven against a real Bunny library: the TUS headers and signature, processing status codes and playback links. `npm run check:storage` covers the server side; the browser upload needs one real test after the account exists.

## Testing with a real video

`npm run check:storage` creates an **empty** test video. Bunny shows its ordinary player page for an empty video before it looks at the token, so the check cannot judge the playback protection and reports it as **UNVERIFIED** (not a pass, not a failure). Prove it once with a real video, through the real website:

1. Start the API with the real R2 and Bunny drivers but the throwaway database (nothing is saved except the files and the video you upload):

   ```powershell
   cd Backend
   $env:DEV_REAL_DRIVERS = "storage,video"
   npm run dev:memory
   node scripts/seed-demo.js     # in a second terminal; uploads a small PDF to your real bucket
   ```

   Start the website as usual (`npm run dev` in `Frontend`). The R2 CORS policy must allow `http://localhost:3000`.

2. Sign in as `instructor@eds.test`, open **My Modules**, the first module, **Materials**, **Add material**, and choose a short video (a phone clip of a few MB is enough). It uploads straight to Bunny. Bunny then encodes it, which takes from seconds to a couple of minutes: press **Check again** until it is ready, and publish it.
3. Sign in as `student@eds.test` (owns that module), open **My Learning**, the module, and press **Watch**. The video should play with the faint name watermark. Also open the seeded PDF: its pages should load (this proves R2 from the browser, including CORS).
4. Prove the protection, with the browser's developer tools open on the network tab:
   - Copy the player address (`https://iframe.mediadelivery.net/embed/<library>/<video>?token=…&expires=…`) into a new tab: it plays, because the token is valid.
   - Change any character of `token=` and reload: it must **refuse** to play. If it still plays, token authentication is not active.
   - Remove `?token=…&expires=…` entirely: it must refuse.
   - Open `https://iframe.mediadelivery.net/play/<library>/<video>` (the "direct play" address): it must refuse. If it plays, turn **Enable direct play** off in the library's security settings.
   If an upload seems to have vanished, `npm run check:video` lists what is really in your Bunny library (status, stored size, encoding progress) without changing anything.
5. Delete the test video in the Bunny dashboard and the test objects in the bucket if you want a clean account.

Costs are tiny (one short video and a few kilobytes), but this is real money and real data: use a clip you do not mind being stored on Bunny.
