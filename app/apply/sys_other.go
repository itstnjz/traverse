//go:build !windows

package main

import "time"

func closed(pid int, d time.Duration)                     {}
func register(root, version string)                       {}
func window(j job, shown func() bool, over chan struct{}) { <-over }
func refresh()                                            {}
