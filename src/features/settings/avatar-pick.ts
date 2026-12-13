// The photo picked for the avatar, on its way to the crop overlay. An overlay lives in the URL (`?view=avatar`) and a file cannot, so
// the picker (`AvatarField`) leaves the file here and the overlay (`AvatarCrop`) reads it. Cleared when the overlay is gone.
let pending: File | null = null

export const setPendingAvatar = (file: File | null): void => {
  pending = file
}

export const getPendingAvatar = (): File | null => pending
