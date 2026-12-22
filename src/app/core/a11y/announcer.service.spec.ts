import { Announcer } from './announcer.service';

describe('Announcer', () => {
  let announcer: Announcer;

  beforeEach(() => {
    vi.useFakeTimers();
    announcer = new Announcer();
  });

  afterEach(() => {
    announcer.ngOnDestroy();
    vi.useRealTimers();
  });

  it('starts empty', () => {
    expect(announcer.message()).toBe('');
  });

  it('speaks a message after the quiet period', () => {
    announcer.announce('Lands 2:18 PM local');
    expect(announcer.message()).toBe('');
    vi.advanceTimersByTime(499);
    expect(announcer.message()).toBe('');
    vi.advanceTimersByTime(1);
    expect(announcer.message()).toBe('Lands 2:18 PM local');
  });

  it('speaks straight away when the delay is 0', () => {
    announcer.announce('Sending your details…', 0);
    vi.advanceTimersByTime(0);
    expect(announcer.message()).toBe('Sending your details…');
  });

  it('speaks only the last of a burst, such as typing a time', () => {
    announcer.announce('Lands 1:00 AM local');
    vi.advanceTimersByTime(200);
    announcer.announce('Lands 1:30 AM local');
    vi.advanceTimersByTime(200);
    announcer.announce('Lands 1:35 PM local');
    vi.advanceTimersByTime(499);
    expect(announcer.message()).toBe('');
    vi.advanceTimersByTime(1);
    expect(announcer.message()).toBe('Lands 1:35 PM local');
  });

  it('empties the region as soon as a new message is queued, so the old one is not repeated', () => {
    announcer.announce('First', 0);
    vi.advanceTimersByTime(0);
    expect(announcer.message()).toBe('First');

    announcer.announce('Second');
    expect(announcer.message()).toBe('');
  });

  it('speaks the same message again when it is announced twice', () => {
    const seen: string[] = [];
    const record = () => seen.push(announcer.message());

    announcer.announce('Same', 0);
    vi.advanceTimersByTime(0);
    record();
    announcer.announce('Same', 0);
    record(); // emptied first, which is what makes a screen reader treat the next text as new
    vi.advanceTimersByTime(0);
    record();

    expect(seen).toEqual(['Same', '', 'Same']);
  });

  it('can drop a message that has not been spoken yet', () => {
    announcer.announce('About a page the guest has left');
    announcer.clear();
    vi.advanceTimersByTime(1000);
    expect(announcer.message()).toBe('');
  });

  it('clears an already spoken message', () => {
    announcer.announce('Hello', 0);
    vi.advanceTimersByTime(0);
    announcer.clear();
    expect(announcer.message()).toBe('');
  });

  it('does not speak after it is destroyed', () => {
    announcer.announce('Too late');
    announcer.ngOnDestroy();
    vi.advanceTimersByTime(1000);
    expect(announcer.message()).toBe('');
  });
});
