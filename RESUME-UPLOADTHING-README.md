# Resume storage

Base resumes are stored as plain text files in UploadThing. MongoDB stores only
the resume metadata and the UploadThing file key.

## Configuration

Set these variables in the backend `.env` file:

```env
UPLOADTHING_TOKEN=your-uploadthing-token
MAX_RESUME_SIZE_BYTES=1048576
```

The token is read only by the backend. Never commit it or expose it to the
frontend. If a token is exposed, revoke it and create a replacement.

## Flow

1. The authenticated client sends the resume name and LaTeX content as JSON to
   `POST /api/resumes`.
2. The `ResumeController` validates the content and size limit.
3. `UploadThingResumeStorage` uploads the content as a `.txt` file.
4. MongoDB stores the returned UploadThing file key with the resume metadata.
5. Resume content is fetched from UploadThing only when requested.
6. Deleting a resume removes both its MongoDB record and its UploadThing file.

The storage adapter exposes only `upload`, `download`, and `destroy`, so the
controller and repository do not depend on UploadThing.
