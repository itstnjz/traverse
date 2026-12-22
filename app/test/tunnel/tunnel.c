// Runs the iPhone's Xray library on a real tunnel (macOS, as root), the way PacketTunnelProvider.swift does.
// tunnel REQUEST.json: prints the tunnel's name. USR1 starts Xray afresh on the same tunnel. TERM stops and prints the peak memory.
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <mach/mach.h>
#include <net/if_utun.h>
#include <sys/ioctl.h>
#include <sys/kern_control.h>
#include <sys/socket.h>
#include <sys/sys_domain.h>
extern char *CGoInvoke(char *); extern void CGoFree(char *);
static int call(char *q) { char *a = CGoInvoke(q); int ok = a && strstr(a, "\"success\":true"); if (!ok) fprintf(stderr, "Xray: %s\n", a ? a : "nothing"); CGoFree(a); return ok; }
static void memory(const char *when) {
  task_vm_info_data_t v; mach_msg_type_number_t n = TASK_VM_INFO_COUNT;
  if (task_info(mach_task_self(), TASK_VM_INFO, (task_info_t)&v, &n) == 0) { printf("memory %s: %.1f MB now, %.1f MB at most\n", when, v.phys_footprint / 1048576.0, v.ledger_phys_footprint_peak / 1048576.0); fflush(stdout); }
}
int main(int c, char **v) {
  struct ctl_info i = {0}; strcpy(i.ctl_name, UTUN_CONTROL_NAME); int fd = socket(PF_SYSTEM, SOCK_DGRAM, SYSPROTO_CONTROL);
  if (fd < 0 || ioctl(fd, CTLIOCGINFO, &i)) return perror("utun"), 1;
  struct sockaddr_ctl s = {.sc_len = sizeof s, .sc_family = AF_SYSTEM, .ss_sysaddr = AF_SYS_CONTROL, .sc_id = i.ctl_id, .sc_unit = 0};
  if (connect(fd, (struct sockaddr *)&s, sizeof s)) return perror("connect"), 1;
  char name[64]; socklen_t l = sizeof name; getsockopt(fd, SYSPROTO_CONTROL, UTUN_OPT_IFNAME, name, &l);
  FILE *f = fopen(v[1], "r"); static char t[1 << 20], q[1 << 20]; t[fread(t, 1, sizeof t - 1, f)] = 0; char *at = strstr(t, "TUNFD"); if (!at) return 1; *at = 0;
  snprintf(q, sizeof q, "%s%d%s", t, fd, at + 5);
  sigset_t w; sigemptyset(&w); sigaddset(&w, SIGUSR1); sigaddset(&w, SIGTERM); sigprocmask(SIG_BLOCK, &w, 0);
  memory("before"); if (!call(q)) return 1; printf("tunnel %s\n", name); fflush(stdout);
  for (int g; !sigwait(&w, &g);) { memory(g == SIGTERM ? "at the end" : "before starting afresh"); call("{\"apiVersion\":3,\"method\":\"stopXray\",\"payload\":{}}"); if (g == SIGTERM) return 0; if (!call(q)) return 1; puts("started afresh"); fflush(stdout); }
}
