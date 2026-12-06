//! Byte observations only: no frame contents, key material or delivery claims.
use std::io::{self, Read, Write};

pub(super) struct Counted<T> {
    pub inner: T,
    bytes: u64,
}

impl<T> Counted<T> {
    pub fn new(inner: T) -> Self {
        Self { inner, bytes: 0 }
    }

    pub fn observed_bytes(&self) -> u64 {
        self.bytes
    }

    pub fn reset(&mut self) {
        self.bytes = 0;
    }
}

impl<T: Read> Read for Counted<T> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let count = self.inner.read(buffer)?;
        self.bytes += count as u64;
        Ok(count)
    }
}

impl<T: Write> Write for Counted<T> {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        let count = self.inner.write(buffer)?;
        self.bytes += count as u64;
        Ok(count)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::net::UnixStream;

    #[test]
    fn actual_pipe_counts_partial_consumption_and_eof_once() {
        let (sender, receiver) = UnixStream::pair().unwrap();
        let mut sender = Counted::new(sender);
        let mut receiver = Counted::new(receiver);
        sender.write_all(b"\0\0\0\x04body").unwrap();
        sender.flush().unwrap();
        sender.inner.shutdown(std::net::Shutdown::Write).unwrap();
        let mut prefix = [0; 4];
        receiver.read_exact(&mut prefix).unwrap();
        assert_eq!(receiver.observed_bytes(), 4);
        let mut first = [0; 1];
        receiver.read_exact(&mut first).unwrap();
        let mut rest = Vec::new();
        receiver.read_to_end(&mut rest).unwrap();
        assert_eq!(first, *b"b");
        assert_eq!(rest, b"ody");
        assert_eq!(receiver.observed_bytes(), 8);
        assert_eq!(sender.observed_bytes(), receiver.observed_bytes());
        receiver.read_to_end(&mut rest).unwrap();
        assert_eq!(receiver.observed_bytes(), 8);
        receiver.reset();
        assert_eq!(receiver.observed_bytes(), 0);
    }

    #[test]
    fn actual_nonblocking_failure_and_reset_keep_only_transferred_bytes() {
        let (mut sender, receiver) = UnixStream::pair().unwrap();
        receiver.set_nonblocking(true).unwrap();
        let mut receiver = Counted::new(receiver);
        let mut bytes = [0; 32];
        assert_eq!(
            receiver.read(&mut bytes).unwrap_err().kind(),
            io::ErrorKind::WouldBlock
        );
        assert_eq!(receiver.observed_bytes(), 0);
        sender.write_all(b"first").unwrap();
        assert_eq!(receiver.read(&mut bytes).unwrap(), 5);
        assert_eq!(
            receiver.read(&mut bytes).unwrap_err().kind(),
            io::ErrorKind::WouldBlock
        );
        assert_eq!(receiver.observed_bytes(), 5);
        receiver.reset();
        sender.write_all(b"next").unwrap();
        assert_eq!(receiver.read(&mut bytes).unwrap(), 4);
        assert_eq!(receiver.observed_bytes(), 4);
    }

    #[test]
    fn partial_write_then_failure_retains_actual_count() {
        struct ShortWriter(bool);
        impl Write for ShortWriter {
            fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
                if self.0 {
                    return Err(io::Error::from(io::ErrorKind::BrokenPipe));
                }
                self.0 = true;
                Ok(bytes.len().min(2))
            }
            fn flush(&mut self) -> io::Result<()> {
                Ok(())
            }
        }
        let mut writer = Counted::new(ShortWriter(false));
        assert_eq!(
            writer.write_all(b"not-all-delivered").unwrap_err().kind(),
            io::ErrorKind::BrokenPipe
        );
        assert_eq!(writer.observed_bytes(), 2);
    }
}
