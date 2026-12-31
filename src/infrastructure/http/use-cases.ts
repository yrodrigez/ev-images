import type { GetImageContent } from "../../application/use-cases/delivery/get-image-content.js";
import type { GetPublicImage } from "../../application/use-cases/delivery/get-public-image.js";
import type { GetSignedImage } from "../../application/use-cases/delivery/get-signed-image.js";
import type { CreateFolder } from "../../application/use-cases/folders/create-folder.js";
import type { DeleteFolder } from "../../application/use-cases/folders/delete-folder.js";
import type { ListFolders } from "../../application/use-cases/folders/list-folders.js";
import type { UpdateFolder } from "../../application/use-cases/folders/update-folder.js";
import type { GetImage } from "../../application/use-cases/images/get-image.js";
import type { ListImages } from "../../application/use-cases/images/list-images.js";
import type { TrashImage } from "../../application/use-cases/images/trash-image.js";
import type { UpdateImage } from "../../application/use-cases/images/update-image.js";
import type { DeleteForever } from "../../application/use-cases/trash/delete-forever.js";
import type { ListTrash } from "../../application/use-cases/trash/list-trash.js";
import type { RestoreImage } from "../../application/use-cases/trash/restore-image.js";
import type { CreateUpload } from "../../application/use-cases/uploads/create-upload.js";
import type { ReceiveUpload } from "../../application/use-cases/uploads/receive-upload.js";
import type { CreateViewUrl } from "../../application/use-cases/view-urls/create-view-url.js";
import type { RevokeViewUrls } from "../../application/use-cases/view-urls/revoke-view-urls.js";

export interface UseCases {
    createUpload: CreateUpload;
    receiveUpload: ReceiveUpload;
    listImages: ListImages;
    getImage: GetImage;
    updateImage: UpdateImage;
    trashImage: TrashImage;
    getImageContent: GetImageContent;
    getPublicImage: GetPublicImage;
    getSignedImage: GetSignedImage;
    createViewUrl: CreateViewUrl;
    revokeViewUrls: RevokeViewUrls;
    listFolders: ListFolders;
    createFolder: CreateFolder;
    updateFolder: UpdateFolder;
    deleteFolder: DeleteFolder;
    listTrash: ListTrash;
    restoreImage: RestoreImage;
    deleteForever: DeleteForever;
}
