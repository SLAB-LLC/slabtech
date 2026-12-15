/**
 * Google Drive training videos (video_type 'drive'): the owner pastes the file's share link, kept in
 * training_videos.youtube_url (the video's link column). The file has to be shared as "Anyone with the link"
 * for reps to play it, in the app or here; Drive's own preview player does the streaming.
 */

/** The file id from any Drive link: /file/d/<id>/view, open?id=<id>, uc?id=<id> */
export function driveFileId(url: string | null | undefined): string | null {
  const s = String(url || '')
  if (!/drive\.google\.com|docs\.google\.com/.test(s)) return null
  const m = s.match(/\/file\/d\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/)
  return m ? m[1] : null
}

/** Drive's embeddable player for the file */
export const driveEmbedUrl = (url: string | null | undefined) => {
  const id = driveFileId(url)
  return id ? `https://drive.google.com/file/d/${id}/preview` : null
}

/** Drive's thumbnail of the file (shows once the file is shared by link) */
export const driveThumbnailUrl = (url: string | null | undefined) => {
  const id = driveFileId(url)
  return id ? `https://drive.google.com/thumbnail?id=${id}&sz=w640` : null
}
