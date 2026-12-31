# ev-images

Stores, organises and delivers images for the Everlasting Vendetta sites, deciding who may see each one.

## Content

**Image**:
A picture with a name, an owner, a place and a **Visibility**. Two **Images** may share the same **Blob**.
_Avoid_: File, asset

**Blob**:
The unique content behind one or more **Images**.
_Avoid_: Duplicate, file

**Variant**:
A resized or re-encoded rendition of a **Blob**.
_Avoid_: Thumbnail

## Organisation

**Public Folder**:
The single, service-wide folder whose content is always public, including its subfolders.
_Avoid_: Bucket

**Personal Folder**:
A folder that belongs to one user, who is the only one able to place **Images** in it.

**Trash**:
The deleted **Images** that can still be restored.
_Avoid_: Archive

## Access

**Visibility**:
Who can see an **Image**: public (anyone), restricted (listed users and roles) or private (its owner).

**Manager**:
A user who tidies up other people's **Images** and the **Public Folder**, without being able to see private content.
_Avoid_: Moderator

**Signed Upload URL**:
A short-lived, single-use permission to send the content of one **Image**.

**Signed View URL**:
A temporary permission to see an **Image** without identifying oneself.
_Avoid_: Share link, temporary public image
