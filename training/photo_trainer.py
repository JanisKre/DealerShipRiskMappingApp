"""OBBTrainer whose training tiles also pass through `augment.Photo` (train.py, `*-photo`).

A module of its own with plain classes: the loader's worker processes find the dataset class
by its name, and scripts that do not train need no torch.
"""

from __future__ import annotations

from copy import copy

from ultralytics.data.dataset import YOLODataset
from ultralytics.models.yolo.obb import OBBTrainer

from augment import Photo


class PhotoDataset(YOLODataset):
    def build_transforms(self, hyp):
        """Called at the start, and again when mosaic is switched off for the last epochs."""
        transforms = super().build_transforms(hyp)
        if self.augment:
            transforms.insert(len(transforms.transforms) - 1, Photo())  # the last one makes the tensor
        return transforms


class PhotoTrainer(OBBTrainer):
    def build_dataset(self, img_path, mode="train", batch=None):
        dataset = super().build_dataset(img_path, mode, batch)
        if mode == "train":
            dataset.__class__ = PhotoDataset
            dataset.transforms = dataset.build_transforms(copy(self.args))
        return dataset
