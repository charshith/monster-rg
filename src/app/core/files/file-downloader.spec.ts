import { FileDownloader } from './file-downloader';

describe('FileDownloader', () => {
  let created: Blob[];
  let clicked: { download: string; href: string }[];

  beforeEach(() => {
    vi.useFakeTimers();
    created = [];
    clicked = [];
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn((blob: Blob) => (created.push(blob), 'blob:fake-url')),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ download: this.download, href: this.href });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('saves the text as a file with the given name and type', async () => {
    new FileDownloader().download('pickup.ics', 'BEGIN:VCALENDAR', 'text/calendar;charset=utf-8');

    expect(clicked).toEqual([{ download: 'pickup.ics', href: 'blob:fake-url' }]);
    expect(created[0].type).toBe('text/calendar;charset=utf-8');
    expect(await created[0].text()).toBe('BEGIN:VCALENDAR');
  });

  it('keeps line breaks exactly as given', async () => {
    new FileDownloader().download('a.ics', 'a\r\nb\r\n', 'text/calendar');
    expect(await created[0].text()).toBe('a\r\nb\r\n');
  });

  it('leaves nothing behind in the page', () => {
    new FileDownloader().download('a.ics', 'x', 'text/plain');
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('releases the temporary address after a moment, not before the download has started', () => {
    new FileDownloader().download('a.ics', 'x', 'text/plain');
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fake-url');
  });
});
