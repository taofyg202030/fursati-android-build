# Profile photos and chat media

## Profile photo
- Users upload JPG, PNG, WEBP, or GIF images up to 5 MiB.
- The image is stored in the public `profile-avatars` bucket under the user's UUID folder.
- The profile's `avatar_url` is updated after a successful upload.
- A member-authorized database function returns only the other participant's display name and avatar for conversations the current user belongs to; hidden names are not fetched through the public directory.

## Conversation attachments
- Images are limited to 8 MiB.
- Voice notes are limited to 15 MiB and use a browser-supported MediaRecorder audio format.
- Files are stored in the private `chat-media` bucket under `conversation-id/user-id/`.
- The client creates one-hour signed URLs only for media belonging to conversations the current user participates in.
- Storage insert policies require an open conversation, both payment flags, both approvals, and available contact-unlock status.
- Media is immutable from the client after sending.

## Database rollout
Apply `20261205020000_profile_and_chat_media.sql` only after the existing schema, conversation, contact-unlock, and registration/security migrations have been validated in a disposable test database. Do not run it against production until the RLS and storage-policy tests pass.

## Android microphone
The APK workflow declares `android.permission.RECORD_AUDIO` in the generated manifest. Physical-device testing must still confirm that Android WebView requests and receives microphone permission before voice-note recording is enabled for production.
