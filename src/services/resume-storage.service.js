import { UTApi, UTFile } from "uploadthing/server";

export class UploadThingResumeStorage {
  constructor({ client = new UTApi() } = {}) {
    this.client = client;
  }

  async upload(storageKey, content) {
    const result = await this.client.uploadFiles(
      new UTFile([Buffer.from(content, "utf8")], `${storageKey.split("/").pop()}.txt`, {
        type: "text/plain",
      }),
    );

    if (result.error || !result.data?.key) {
      throw new Error(result.error?.message || "UploadThing did not return a file key.");
    }

    return result.data;
  }

  async download(storageKey) {
    const response = await fetch(`https://utfs.io/f/${storageKey}`);
    if (!response.ok) throw new Error("Unable to download the resume from UploadThing.");
    return response.text();
  }

  destroy(storageKey) {
    return this.client.deleteFiles(storageKey);
  }
}
