# Personal watermark and downloads

Every student who views or downloads study material carries a faint personal mark, so a leaked copy can be traced.

- **The mark** is the first name, the initial of the last name and a short code, for example `Sara S. · EDS-4F7K9A`. The code is the last six characters of the user id. It contains no email address. Names with non-Latin letters show only the code.
- **Images and PDF pages** are stamped on the server for each request (`sharp`), so the mark is part of the picture and cannot be removed by hiding a page element. Responses are `private, no-store`.
- **Downloadable PDFs and images** are stamped for the student on download. Staff (instructors of the module and admins) always get the untouched original.
- **Videos** and **Office files** cannot be stamped. Videos get a faint tile over the player while watching. A downloaded video or Office file carries no mark.
- **Instructors choose per material**: *View only* (default) or *Allow download*. Videos can be made downloadable too.
- **Finding the owner**: in the admin Users page, search for the code (`EDS-4F7K9A` or just `4F7K9A`).

## Video downloads (Bunny)

1. In the library turn on **MP4 Fallback**.
2. Set `BUNNY_CDN_HOSTNAME` (the library's pull-zone hostname) and `BUNNY_CDN_TOKEN_KEY` (the pull zone's Token Authentication key). Optionally `BUNNY_DOWNLOAD_FILE` (default `play_720p.mp4`).
3. Without these, trying to allow a video download returns `VIDEO_DOWNLOAD_NOT_SET_UP`.

The signed link follows Bunny's documented token format but has not been checked against a real library: download one video once before launch.

## Server notes

The mark is drawn from SVG text, which needs a system font. On Ubuntu run `sudo apt install fonts-dejavu-core`.
