//! Minimal DER reader that extracts the subject name and expiry date from an X.509 certificate.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CertSummary {
    pub subject: String,
    pub not_after: Option<String>,
}

/// Read one DER TLV from the start of `data`. Returns (tag, value, rest).
fn read_tlv(data: &[u8]) -> Option<(u8, &[u8], &[u8])> {
    let tag = *data.first()?;
    let first_len = *data.get(1)?;
    let (len, header) = if first_len < 0x80 {
        (first_len as usize, 2)
    } else {
        let n = (first_len & 0x7F) as usize;
        if n == 0 || n > 3 || data.len() < 2 + n {
            return None;
        }
        let mut l = 0usize;
        for b in &data[2..2 + n] {
            l = (l << 8) | *b as usize;
        }
        (l, 2 + n)
    };
    let end = header.checked_add(len)?;
    if data.len() < end {
        return None;
    }
    Some((tag, &data[header..end], &data[end..]))
}

fn decode_name(name: &[u8]) -> String {
    let mut cn = None;
    let mut org = None;
    let mut rest = name;
    while let Some((_, set, next)) = read_tlv(rest) {
        rest = next;
        let mut inner = set;
        while let Some((_, atv, after)) = read_tlv(inner) {
            inner = after;
            let Some((0x06, oid, value_part)) = read_tlv(atv) else {
                continue;
            };
            let Some((_, value, _)) = read_tlv(value_part) else {
                continue;
            };
            let text = String::from_utf8_lossy(value).to_string();
            match oid {
                [0x55, 0x04, 0x03] => cn = Some(text),
                [0x55, 0x04, 0x0A] => org = Some(text),
                _ => {}
            }
        }
    }
    match (cn, org) {
        (Some(c), Some(o)) => format!("{} ({})", c, o),
        (Some(c), None) => c,
        (None, Some(o)) => o,
        (None, None) => String::new(),
    }
}

fn decode_time(tag: u8, value: &[u8]) -> Option<String> {
    let s = std::str::from_utf8(value).ok()?;
    let (year, rest) = match tag {
        0x17 if s.len() >= 6 => {
            let yy: u32 = s.get(0..2)?.parse().ok()?;
            let year = if yy >= 50 { 1900 + yy } else { 2000 + yy };
            (year, s.get(2..)?)
        }
        0x18 if s.len() >= 8 => (s.get(0..4)?.parse().ok()?, s.get(4..)?),
        _ => return None,
    };
    let month = rest.get(0..2)?;
    let day = rest.get(2..4)?;
    Some(format!("{:04}-{}-{}", year, month, day))
}

pub fn parse_cert_summary(der: &[u8]) -> Option<CertSummary> {
    let (0x30, cert, _) = read_tlv(der)? else {
        return None;
    };
    let (0x30, tbs, _) = read_tlv(cert)? else {
        return None;
    };

    let mut rest = tbs;
    // Optional [0] version
    let (tag, _, next) = read_tlv(rest)?;
    if tag == 0xA0 {
        rest = next;
    }
    let (_, _, rest) = read_tlv(rest)?; // serialNumber
    let (_, _, rest) = read_tlv(rest)?; // signature algorithm
    let (_, _, rest) = read_tlv(rest)?; // issuer
    let (0x30, validity, rest) = read_tlv(rest)? else {
        return None;
    };
    let (0x30, subject, _) = read_tlv(rest)? else {
        return None;
    };

    let (_, _, after_nb) = read_tlv(validity)?;
    let (na_tag, na_val, _) = read_tlv(after_nb)?;

    Some(CertSummary {
        subject: decode_name(subject),
        not_after: decode_time(na_tag, na_val),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tlv(tag: u8, value: &[u8]) -> Vec<u8> {
        let mut out = vec![tag];
        if value.len() < 0x80 {
            out.push(value.len() as u8);
        } else {
            out.push(0x82);
            out.push((value.len() >> 8) as u8);
            out.push((value.len() & 0xFF) as u8);
        }
        out.extend_from_slice(value);
        out
    }

    #[test]
    fn test_parse_cert_summary_cn_and_expiry() {
        let cn_atv = tlv(0x30, &[tlv(0x06, &[0x55, 0x04, 0x03]), tlv(0x0C, b"Alice")].concat());
        let subject = tlv(0x30, &tlv(0x31, &cn_atv));
        let issuer = tlv(0x30, &[]);
        let validity = tlv(
            0x30,
            &[tlv(0x17, b"240101000000Z"), tlv(0x17, b"341231235959Z")].concat(),
        );
        let tbs = tlv(
            0x30,
            &[
                tlv(0xA0, &tlv(0x02, &[2])),
                tlv(0x02, &[1]),
                tlv(0x30, &[]),
                issuer,
                validity,
                subject,
            ]
            .concat(),
        );
        let cert = tlv(0x30, &tbs);

        let summary = parse_cert_summary(&cert).unwrap();
        assert_eq!(summary.subject, "Alice");
        assert_eq!(summary.not_after.as_deref(), Some("2034-12-31"));
    }

    #[test]
    fn test_parse_cert_summary_rejects_garbage() {
        assert!(parse_cert_summary(&[0x01, 0x02, 0x03]).is_none());
    }
}
