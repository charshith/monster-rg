import { Injectable } from '@angular/core';

/**
 * Saves text the page has built as a file on the guest's device. Nothing is uploaded: the file is made in the browser.
 * A separate service so tests can fake it, since a real download can't be observed in a test.
 */
@Injectable({ providedIn: 'root' })
export class FileDownloader {
  download(filename: string, content: string, mimeType: string): void {
    const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    // Revoking straight away can cancel the download in some browsers, so give it a moment.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
