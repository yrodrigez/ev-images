# Content-addressed storage, image ids in URLs

Files are stored once under the sha256 of their content, but every URL uses the id of the Image. Two people can upload the same picture with different visibility: a URL built from the hash would be shared by both, so making one public would expose the other, and deleting one would not retire its link.

## Consequences

Responses cannot be cached forever, because the visibility behind an id can change. Public images are cached for a limited time, so a retired image may survive in caches for that long.
