package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// Xray answers questions about its counters over gRPC. Its own command line can ask too, but every such question starts a whole
// second Xray, which on a small server with many customers costs more than the panel itself. These few lines speak just enough of the
// protocol to ask the running one directly.
const statsOf = "xray.app.stats.command.StatsService/"

func (x *Xray) askAt(port int, method string, msg []byte) ([]byte, error) {
	b := make([]byte, 5, 5+len(msg))
	binary.BigEndian.PutUint32(b[1:], uint32(len(msg)))
	ctx, stop := context.WithTimeout(context.Background(), 15*time.Second)
	defer stop()
	q, err := http.NewRequestWithContext(ctx, "POST", fmt.Sprintf("http://127.0.0.1:%d/%s", port, method), bytes.NewReader(append(b, msg...)))
	if err != nil {
		return nil, err
	}
	q.Header.Set("Content-Type", "application/grpc")
	q.Header.Set("TE", "trailers")
	r, err := h2c.Do(q)
	if err != nil {
		return nil, err
	}
	defer r.Body.Close()
	b, err = io.ReadAll(io.LimitReader(r.Body, 256<<20))
	if err != nil {
		return nil, err
	}
	s := r.Trailer.Get("Grpc-Status")
	if s == "" {
		s = r.Header.Get("Grpc-Status")
	}
	if r.StatusCode != 200 || s != "0" {
		return nil, fmt.Errorf("Xray's interface: %d, status %q %s", r.StatusCode, s, r.Trailer.Get("Grpc-Message")+r.Header.Get("Grpc-Message"))
	}
	if len(b) < 5 || b[0] != 0 || int(binary.BigEndian.Uint32(b[1:5])) != len(b)-5 {
		return nil, errProto
	}
	return b[5:], nil
}

var errProto = errors.New("Xray's interface gave an answer that cannot be read")

// pbFields walks through a protobuf message: numbers come in n, texts and inner messages in b.
func pbFields(m []byte, f func(tag int, n uint64, b []byte) error) error {
	for len(m) > 0 {
		k, w := binary.Uvarint(m)
		if w <= 0 {
			return errProto
		}
		m = m[w:]
		var n uint64
		var b []byte
		switch k & 7 {
		case 0:
			if n, w = binary.Uvarint(m); w <= 0 {
				return errProto
			}
			m = m[w:]
		case 2:
			l, w := binary.Uvarint(m)
			if w <= 0 || l > uint64(len(m)-w) {
				return errProto
			}
			b, m = m[w:w+int(l)], m[w+int(l):]
		case 1, 5:
			l := 8
			if k&7 == 5 {
				l = 4
			}
			if len(m) < l {
				return errProto
			}
			m = m[l:]
			continue
		default:
			return errProto
		}
		if err := f(int(k>>3), n, b); err != nil {
			return err
		}
	}
	return nil
}

// counters reads all traffic since the last time.
func (x *Xray) counters() (users, inb map[string]*traffic, err error) { return x.countersAt(x.port()) }
func (x *Xray) countersAt(port int) (users, inb map[string]*traffic, err error) {
	b, err := x.askAt(port, statsOf+"QueryStats", []byte{2 << 3, 1}) // reset
	if err != nil {
		return nil, nil, err
	}
	users, inb = map[string]*traffic{}, map[string]*traffic{}
	return users, inb, pbFields(b, func(tag int, _ uint64, s []byte) error {
		if tag != 1 {
			return nil
		}
		name, v := "", int64(0)
		if err := pbFields(s, func(tag int, n uint64, b []byte) error {
			if tag == 1 {
				name = string(b)
			} else if tag == 2 {
				v = int64(n)
			}
			return nil
		}); err != nil {
			return err
		}
		book(users, inb, name, v)
		return nil
	})
}

// online lists the addresses of everyone connected, by the user's key.
func (x *Xray) online() (map[string][]string, error) { return x.onlineAt(x.port()) }
func (x *Xray) onlineAt(port int) (map[string][]string, error) {
	b, err := x.askAt(port, statsOf+"GetUsersStats", nil)
	if err != nil {
		return nil, err
	}
	out := map[string][]string{}
	return out, pbFields(b, func(tag int, _ uint64, u []byte) error {
		if tag != 1 {
			return nil
		}
		who, ips := "", []string{}
		if err := pbFields(u, func(tag int, _ uint64, b []byte) error {
			if tag == 1 {
				who = string(b)
			} else if tag == 2 {
				return pbFields(b, func(tag int, _ uint64, b []byte) error {
					if tag == 1 {
						ips = append(ips, string(b))
					}
					return nil
				})
			}
			return nil
		}); err != nil {
			return err
		}
		out[who] = ips
		return nil
	})
}

// book adds one of Xray's counters, named like user>>>7.a>>>traffic>>>uplink.
func book(users, inb map[string]*traffic, name string, v int64) {
	p := strings.Split(name, ">>>")
	if len(p) != 4 || p[2] != "traffic" {
		return
	}
	m := users
	if p[0] == "inbound" {
		m = inb
	} else if p[0] != "user" {
		return
	}
	t := m[p[1]]
	if t == nil {
		t = &traffic{}
		m[p[1]] = t
	}
	if p[3] == "uplink" {
		t.Up += v
	} else {
		t.Down += v
	}
}
