const express = require("express");
const mongoose = require("mongoose");
const fs = require("fs");
const path = require("path");
const { getGridFSBucket } = require("../config/gridfs");

const router = express.Router();
const uploadsRoot = path.resolve(__dirname, "..", "uploads");

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const findLegacyUpload = async (originalName) => {
  if (typeof originalName !== "string" || !originalName.trim()) return null;

  const fileName = path.posix.basename(originalName.replace(/\\/g, "/"));
  if (!fileName || fileName === "." || fileName === "..") return null;

  const extension = path.extname(fileName);
  const baseName = path.basename(fileName, extension);
  const generatedName = new RegExp(`^${escapeRegex(baseName)}-\\d+${escapeRegex(extension)}$`, "i");
  const directories = [
    uploadsRoot,
    path.join(uploadsRoot, "images"),
    path.join(uploadsRoot, "videos"),
  ];

  for (const directory of directories) {
    let entries;
    try {
      entries = await fs.promises.readdir(directory);
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }

    const match = entries.find((entry) => entry === fileName) ||
      entries.find((entry) => generatedName.test(entry));
    if (match) return path.join(directory, match);
  }

  return null;
};

router.get("/:fileId", async (req, res) => {
  try {
    const { fileId } = req.params;

    if (!mongoose.isValidObjectId(fileId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid file ID",
      });
    }

    const bucket = getGridFSBucket();

    const files = await bucket
      .find({
        _id: new mongoose.Types.ObjectId(fileId),
      })
      .toArray();

    if (!files.length) {
      return res.status(404).json({
        success: false,
        message: "Media file not found",
      });
    }

    const file = files[0];

    res.set("Cache-Control", "public, max-age=31536000, immutable");
    if (file.uploadDate) {
      res.set("Last-Modified", file.uploadDate.toUTCString());
    }

    const chunks = await mongoose.connection.db
      .collection("propertyMedia.chunks")
      .findOne({ files_id: file._id }, { projection: { _id: 1 } });

    if (!chunks) {
      const legacyPath = await findLegacyUpload(file.metadata?.originalName);
      if (legacyPath) {
        res.set("Content-Type", file.contentType || "application/octet-stream");
        return res.sendFile(legacyPath);
      }

      console.error(`GridFS media ${fileId} has no chunks or local legacy copy`);
      return res.status(404).json({
        success: false,
        message: "Media file is unavailable",
      });
    }

    res.set("Content-Type", file.contentType || "application/octet-stream");
    res.set(
      "Content-Disposition",
      `inline; filename="${file.filename}"`
    );

    const downloadStream = bucket.openDownloadStream(file._id);

    downloadStream.on("error", (error) => {
      console.error("GridFS download error:", error);
      if (!res.headersSent) {
        res.status(500).json({
          success: false,
          message: "Unable to read media file",
        });
      }
    });

    downloadStream.pipe(res);
  } catch (error) {
    console.error("Property media error:", error);

    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

module.exports = router;