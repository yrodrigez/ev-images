# Signed View URLs instead of a "public for a while" visibility

We considered a visibility that is public until a date. Instead, an Image stays private or restricted and whoever can see it may create a signed URL that expires. The same mechanism covers temporary sharing and `<img>` tags, which cannot send an `Authorization` header while access tokens last only two minutes.

## Consequences

Anyone holding the URL can see the Image until it expires. The signature includes a version stored on the Image, so all its URLs can be revoked at once, but not one by one.
